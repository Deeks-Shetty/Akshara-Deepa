import React, { useState, useEffect, useMemo } from 'react';
import { 
  BookOpen, 
  LayoutDashboard, 
  Trophy, 
  Target, 
  Zap, 
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Timer,
  ArrowLeft,
  Moon,
  Sun
} from 'lucide-react';
import { 
  Radar, 
  RadarChart, 
  PolarGrid, 
  PolarAngleAxis, 
  ResponsiveContainer 
} from 'recharts';
import confetti from 'canvas-confetti';
import { motion, AnimatePresence } from 'motion/react';
import { auth, db, signInWithGoogle, logout, signUpWithEmail, loginWithEmail, handleFirestoreError, OperationType } from './firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, writeBatch, serverTimestamp } from 'firebase/firestore';
import { cn, SubjectType, UserProgress, Subject, Chapter, Topic, Question } from './types';
import { INITIAL_CURRICULUM, MOCK_QUESTIONS } from './constants';

const ProgressBar = ({ progress, color }: { progress: number; color?: string }) => (
  <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
    <motion.div 
      initial={{ width: 0 }}
      animate={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
      transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
      className="h-full" 
      style={{ 
        backgroundColor: color || 'var(--color-brand-primary)'
      }}
    />
  </div>
);

// --- Animation Variants ---

const pageTransition = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10 },
  transition: { duration: 0.4, ease: [0.23, 1, 0.32, 1] }
};

const containerVariants = {
  animate: {
    transition: {
      staggerChildren: 0.05
    }
  }
};

const itemVariants = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.4, ease: [0.23, 1, 0.32, 1] }
};

// --- Main App ---

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [showLogin, setShowLogin] = useState(false);
  const [view, setView] = useState<'dashboard' | 'syllabus' | 'quiz'>('dashboard');
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [progress, setProgress] = useState<UserProgress>({
    subjects: INITIAL_CURRICULUM,
    dailyGoal: 5,
    dailyGoalProgress: 0,
    streak: 0,
    lastActive: new Date().toISOString(),
    quizHistory: []
  });

  // Handle Auth State
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        await loadUserData(currentUser);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const loadUserData = async (currentUser: User) => {
    const uid = currentUser.uid;
    const userDocPath = `users/${uid}`;
    try {
      const userDoc = await getDoc(doc(db, 'users', uid));
      if (userDoc.exists()) {
        const data = userDoc.data();
        
        // Load subjects from subcollection
        const subjectsPath = `users/${uid}/subjects`;
        const subjectsSnap = await getDocs(collection(db, 'users', uid, 'subjects'));
        let subjects = INITIAL_CURRICULUM;
        
        if (!subjectsSnap.empty) {
          const loadedSubjects = subjectsSnap.docs.map(d => d.data() as Subject);
          // Simple merge/override
          subjects = loadedSubjects;
        }

        const loadedProgress: UserProgress = {
          subjects: subjects,
          dailyGoal: data.dailyGoal || 5,
          dailyGoalProgress: data.dailyGoalProgress || 0,
          streak: data.streak || 0,
          lastActive: data.lastActive || new Date().toISOString(),
          quizHistory: data.quizHistory || []
        };
        
        // Date check logic...
        const last = new Date(loadedProgress.lastActive);
        const today = new Date();
        const isSameDay = last.getDate() === today.getDate() && 
                          last.getMonth() === today.getMonth() && 
                          last.getFullYear() === today.getFullYear();
        
        if (!isSameDay) {
          const diff = today.getTime() - last.getTime();
          const oneDay = 24 * 60 * 60 * 1000;
          if (diff >= oneDay * 2) {
            loadedProgress.streak = 0;
          }
          loadedProgress.dailyGoalProgress = 0;
          loadedProgress.lastActive = today.toISOString();
        }

        setProgress(loadedProgress);
      } else {
        // Initial setup for new user
        const newProgress = {
          uid,
          email: currentUser?.email || '',
          displayName: currentUser?.displayName || '',
          photoURL: currentUser?.photoURL || '',
          dailyGoal: 5,
          dailyGoalProgress: 0,
          streak: 0,
          lastActive: new Date().toISOString(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          quizHistory: []
        };
        await setDoc(doc(db, 'users', uid), newProgress);
        
        // Save initial subjects with the subject's own ID if possible, or random
        const batch = writeBatch(db);
        INITIAL_CURRICULUM.forEach((sub) => {
          const subRef = doc(db, 'users', uid, 'subjects', sub.type.replace(/\s+/g, '_'));
          batch.set(subRef, sub);
        });
        await batch.commit();
      }
    } catch (error) {
      console.error("Critical error loading user data:", error);
      handleFirestoreError(error, OperationType.GET, userDocPath);
    }
  };

  useEffect(() => {
    if (user && !loading) {
      const syncTimeout = setTimeout(async () => {
        const userDocPath = `users/${user.uid}`;
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            dailyGoal: progress.dailyGoal,
            dailyGoalProgress: progress.dailyGoalProgress,
            streak: progress.streak,
            lastActive: progress.lastActive,
            quizHistory: progress.quizHistory,
            updatedAt: serverTimestamp()
          });
        } catch (e) {
          console.error("Sync error:", e);
          handleFirestoreError(e, OperationType.UPDATE, userDocPath);
        }
      }, 2000); // 2 second debounce for root sync
      return () => clearTimeout(syncTimeout);
    }
  }, [progress, user, loading]);

  // Derived stats
  const radarData = useMemo(() => {
    return progress.subjects.map(s => {
      const avgMastery = s.chapters.reduce((acc, c) => acc + c.masteryScore, 0) / s.chapters.length;
      return {
        subject: s.type,
        mastery: Math.round(avgMastery),
        fullMark: 100
      };
    });
  }, [progress]);

  const gapAreas = useMemo(() => {
    const gaps: { subject: string; chapter: Chapter }[] = [];
    progress.subjects.forEach(s => {
      s.chapters.forEach(c => {
        if (c.isGapArea || (c.masteryScore < 50 && c.masteryScore > 0)) {
          gaps.push({ subject: s.type, chapter: c });
        }
      });
    });
    return gaps;
  }, [progress]);

  const toggleTopic = (subjectType: SubjectType, chapterId: string, topicId: string) => {
    setProgress(prev => {
      const next = { ...prev };
      const subject = next.subjects.find(s => s.type === subjectType);
      if (!subject) return prev;
      
      const chapter = subject.chapters.find(c => c.id === chapterId);
      if (!chapter) return prev;
      
      const topic = chapter.topics.find(t => t.id === topicId);
      if (!topic) return prev;
      
      const wasCompleted = topic.completed;
      topic.completed = !topic.completed;
      
      if (!wasCompleted && topic.completed) {
        next.dailyGoalProgress += 1;
        if (next.dailyGoalProgress === next.dailyGoal) {
          confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
          next.streak += 1;
        }
      } else if (wasCompleted && !topic.completed) {
        next.dailyGoalProgress = Math.max(0, next.dailyGoalProgress - 1);
      }

      // Update chapter mastery
      const completedCount = chapter.topics.filter(t => t.completed).length;
      if (chapter.masteryScore === 0) {
        chapter.masteryScore = Math.round((completedCount / chapter.topics.length) * 100);
      } else {
        chapter.masteryScore = Math.min(100, Math.round((completedCount / chapter.topics.length) * 30 + (chapter.masteryScore * 0.7)));
      }
      chapter.isGapArea = chapter.masteryScore < 50;
      
      // Persist specific subject
      if (user) {
        const subId = subject.type.replace(/\s+/g, '_');
        const subPath = `users/${user.uid}/subjects/${subId}`;
        setDoc(doc(db, 'users', user.uid, 'subjects', subId), subject)
          .catch(e => handleFirestoreError(e, OperationType.UPDATE, subPath));
      }
      
      return next;
    });
  };

  const startQuiz = (chapterId: string) => {
    setSelectedChapterId(chapterId);
    setView('quiz');
  };

  const updateQuizScore = (chapterId: string, score: number) => {
    setProgress(prev => {
      const next = { ...prev };
      let subjectRef: Subject | undefined;
      let chapterRef: Chapter | undefined;

      next.subjects.forEach(s => {
        const c = s.chapters.find(ch => ch.id === chapterId);
        if (c) {
          subjectRef = s;
          chapterRef = c;
        }
      });

      if (chapterRef && subjectRef) {
        chapterRef.masteryScore = score;
        chapterRef.isGapArea = score < 50;
        
        // Persist specific subject
        if (user) {
          const subId = subjectRef.type.replace(/\s+/g, '_');
          const subPath = `users/${user.uid}/subjects/${subId}`;
          setDoc(doc(db, 'users', user.uid, 'subjects', subId), subjectRef)
            .catch(e => handleFirestoreError(e, OperationType.UPDATE, subPath));
        }
      }

      next.quizHistory.push({
        id: Math.random().toString(36).substr(2, 9),
        chapterId,
        score,
        date: new Date().toISOString()
      });

      return next;
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
          className="mb-8"
        >
          <Zap className="w-16 h-16 text-brand-primary" fill="currentColor" />
        </motion.div>
        <h2 className="text-2xl font-display text-white mb-2">Akshara-Deepa</h2>
        <p className="text-slate-500 animate-pulse">Illuminating your learning path...</p>
      </div>
    );
  }

  if (!user) {
    if (!showLogin) {
      return <CoverView onGetStarted={() => setShowLogin(true)} />;
    }
    return <LoginView onLogin={signInWithGoogle} onBack={() => setShowLogin(false)} />;
  }

  return (
    <div className="min-h-screen pb-24 bg-black transition-colors duration-300">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-black/80 backdrop-blur-md border-b border-slate-800 px-4 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-brand-primary p-2 rounded-xl shadow-lg shadow-brand-primary/20">
              <BookOpen className="text-white w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl leading-none text-white font-display">Akshara-Deepa</h1>
              <p className="text-xs text-blue-400 font-medium tracking-tight uppercase">SSLC COMPANION</p>
            </div>
          </div>
          
          <div className="flex items-center gap-2 sm:gap-4">
            <div className="hidden sm:flex flex-col items-end">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-tight">Daily Goal</span>
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-brand-primary" />
                <span className="font-display font-bold text-white">{progress.dailyGoalProgress}/{progress.dailyGoal}</span>
              </div>
            </div>
            <motion.button 
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={logout}
              className="p-2 rounded-xl bg-slate-900 text-slate-500 hover:text-white transition-colors"
              title="Logout"
            >
              <Zap className="w-5 h-5" />
            </motion.button>
            <div className="bg-brand-primary/10 px-3 py-1.5 rounded-full flex items-center gap-2 border border-brand-primary/20">
              <Zap className="w-4 h-4 text-brand-primary fill-brand-primary" />
              <span className="font-display font-bold text-brand-primary">{progress.streak}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto p-4 pt-6">
        <AnimatePresence mode="wait">
          {view === 'dashboard' && (
            <motion.div key="dashboard" {...pageTransition} className="space-y-6">
              {/* Goal Progress Banner */}
              <section className="bg-gradient-to-br from-brand-primary via-blue-700 to-black rounded-3xl p-8 text-white shadow-2xl relative overflow-hidden ring-1 ring-white/10">
                <div className="absolute top-0 right-0 w-64 h-64 bg-blue-500/10 rounded-full -mr-32 -mt-32 blur-3xl" />
                <div className="relative z-10 flex flex-col md:flex-row gap-8 items-center text-center md:text-left">
                  <div className="flex-1 space-y-4">
                    <h2 className="text-3xl leading-tight font-display">Empower Your Learning</h2>
                    <p className="text-white/80 text-sm max-w-md font-medium">Keep your study flow consistent to master every chapter by the final exam.</p>
                    <div className="pt-2">
                      <div className="flex justify-between text-xs font-bold mb-2 text-white/70">
                        <span>DAILY MASTERY</span>
                        <span>{Math.round((progress.dailyGoalProgress / progress.dailyGoal) * 100)}%</span>
                      </div>
                      <div className="h-3 w-full bg-white/20 rounded-full overflow-hidden shadow-inner">
                        <motion.div 
                          initial={{ width: 0 }}
                          animate={{ width: `${(progress.dailyGoalProgress / progress.dailyGoal) * 100}%` }}
                          transition={{ duration: 1, ease: 'easeOut' }}
                          className="h-full bg-white shadow-[0_0_10px_#fff]"
                        />
                      </div>
                    </div>
                  </div>
                  <div className="bg-white/10 p-6 rounded-[2.5rem] backdrop-blur-md border border-white/20 shadow-xl">
                    <Trophy className="w-16 h-16 text-blue-300 animate-bounce-slow" />
                  </div>
                </div>
              </section>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Strength Map */}
                <section 
                  onClick={() => setView('syllabus')}
                  className="bg-slate-900 rounded-3xl p-6 border border-slate-800 shadow-sm transition-all hover:border-brand-primary cursor-pointer group"
                >
                  <h3 className="text-lg mb-4 flex items-center justify-between text-white">
                    <div className="flex items-center gap-2">
                      <Target className="w-5 h-5 text-brand-primary" />
                      Mastery Map
                    </div>
                    <ChevronRight size={16} className="text-slate-600 group-hover:text-brand-primary transition-colors" />
                  </h3>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart cx="50%" cy="50%" outerRadius="80%" data={radarData}>
                        <PolarGrid stroke="#1e293b" />
                        <PolarAngleAxis 
                          dataKey="subject" 
                          tick={{ fontSize: 10, fontWeight: 600, fill: '#94a3b8' }} 
                        />
                        <Radar
                          name="Mastery"
                          dataKey="mastery"
                          stroke="#3B82F6"
                          fill="#3B82F6"
                          fillOpacity={0.4}
                        />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* Gap Areas */}
                <section className="bg-slate-900 rounded-3xl p-6 border border-slate-800 shadow-sm transition-colors">
                  <h3 className="text-lg mb-4 flex items-center gap-2 text-white">
                    <AlertCircle className="w-5 h-5 text-brand-error" />
                    Gap Areas
                  </h3>
                  <div className="space-y-3">
                    {gapAreas.length > 0 ? gapAreas.map((gap, i) => (
                      <div key={i} className="flex items-center justify-between p-4 bg-red-950/20 rounded-2xl border border-red-900/30">
                        <div>
                          <p className="text-[10px] font-bold text-brand-error uppercase tracking-wider">{gap.subject}</p>
                          <p className="font-bold text-slate-100">{gap.chapter.title}</p>
                        </div>
                        <div className="text-right">
                          <span className="text-xs font-bold text-brand-error">{gap.chapter.masteryScore}%</span>
                          <button 
                            onClick={() => startQuiz(gap.chapter.id)}
                            className="block text-[10px] font-bold text-brand-primary underline mt-1"
                          >
                            Improve
                          </button>
                        </div>
                      </div>
                    )) : (
                      <div className="flex flex-col items-center justify-center h-48 text-center bg-slate-800/40 border border-dashed border-slate-700 rounded-2xl p-6">
                        <CheckCircle2 className="w-10 h-10 text-slate-700 mb-2" />
                        <p className="text-sm text-slate-400">All subjects balanced! Take a quiz to keep it up.</p>
                      </div>
                    )}
                  </div>
                </section>
              </div>

              {/* Subject Overview */}
              <section className="space-y-4">
                <h3 className="text-xl text-white">Topic Progression</h3>
                <motion.div 
                  variants={containerVariants}
                  initial="initial"
                  animate="animate"
                  className="grid grid-cols-1 sm:grid-cols-3 gap-4"
                >
                  {progress.subjects.map((sub) => {
                    const completedTopics = sub.chapters.reduce((acc, c) => acc + c.topics.filter(t => t.completed).length, 0);
                    const totalTopics = sub.chapters.reduce((acc, c) => acc + c.topics.length, 0);
                    const progressPercentage = Math.round((completedTopics / totalTopics) * 100);

                    return (
                      <motion.button 
                        key={sub.type}
                        variants={itemVariants}
                        whileHover={{ y: -5, shadow: "0 20px 25px -5px rgb(59 130 246 / 0.1), 0 8px 10px -6px rgb(59 130 246 / 0.1)" }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => setView('syllabus')}
                        className="bg-slate-900 p-6 rounded-3xl border border-slate-800 hover:border-brand-primary transition-all text-left group"
                      >
                        <div 
                          className="w-12 h-12 rounded-2xl mb-4 flex items-center justify-center text-white shadow-xl transition-transform group-hover:scale-110"
                          style={{ backgroundColor: sub.color }}
                        >
                          {sub.type === SubjectType.MATHEMATICS ? '∑' : sub.type === SubjectType.SCIENCE ? '⚛' : '🌍'}
                        </div>
                        <h4 className="text-slate-100 mb-1">{sub.type}</h4>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-[10px] font-black text-slate-500 uppercase">{completedTopics}/{totalTopics} TOPICS</span>
                          <span className="text-sm font-display font-bold text-blue-400">{progressPercentage}%</span>
                        </div>
                        <ProgressBar progress={progressPercentage} color={sub.color} />
                      </motion.button>
                    );
                  })}
                </motion.div>
              </section>
            </motion.div>
          )}

          {view === 'syllabus' && (
            <motion.div key="syllabus" {...pageTransition} className="space-y-6">
              <button 
                onClick={() => setView('dashboard')}
                className="flex items-center gap-2 text-slate-500 font-bold text-sm mb-4"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Dashboard
              </button>
              <h2 className="text-3xl text-white">Curriculum Plan</h2>
              
              <div className="space-y-10">
                {progress.subjects.map((sub) => (
                  <div key={sub.type} className="space-y-6">
                    <div className="flex items-center gap-4">
                      <div 
                        className="w-1.5 h-10 rounded-full"
                        style={{ backgroundColor: sub.color }}
                      />
                      <h3 className="text-2xl text-white">{sub.type} Mastery</h3>
                    </div>
                    
                    <div className="space-y-6">
                      {sub.chapters.map((chapter) => (
                        <motion.div 
                          key={chapter.id} 
                          variants={itemVariants}
                          className="bg-slate-900 rounded-[2.5rem] border border-slate-800 overflow-hidden shadow-md"
                        >
                          <div className="p-6 border-b border-slate-800 flex items-center justify-between bg-white/[0.02]">
                            <div>
                              <h4 className="text-xl text-white">{chapter.title}</h4>
                              <div className="flex items-center gap-4 mt-2">
                                <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                                  {chapter.topics.filter(t => t.completed).length}/{chapter.topics.length} LESSONS
                                </span>
                                {chapter.masteryScore > 0 && (
                                  <span className={cn(
                                    "text-[10px] font-black tracking-widest px-3 py-1 rounded-full uppercase",
                                    chapter.masteryScore < 50 ? "bg-red-950/40 text-red-400" : "bg-green-950/40 text-green-400"
                                  )}>
                                    Level: {chapter.masteryScore}%
                                  </span>
                                )}
                              </div>
                            </div>
                            <motion.button 
                              whileHover={{ scale: 1.05 }}
                              whileTap={{ scale: 0.95 }}
                              onClick={() => startQuiz(chapter.id)}
                              className="bg-brand-primary text-white px-6 py-2.5 rounded-2xl text-xs font-black uppercase tracking-widest hover:bg-brand-secondary transition-all shadow-xl shadow-brand-primary/20"
                            >
                              Quiz
                            </motion.button>
                          </div>
                          <div className="p-3 space-y-2">
                            {chapter.topics.map((topic) => (
                              <div key={topic.id} className="border-b border-slate-800/50 last:border-0">
                                <div 
                                  className={cn(
                                    "flex items-center justify-between p-5 rounded-3xl transition-all cursor-pointer group",
                                    topic.completed ? "bg-green-950/10" : "hover:bg-slate-800/40"
                                  )}
                                  onClick={() => toggleTopic(sub.type, chapter.id, topic.id)}
                                >
                                  <div className="flex items-center gap-5">
                                    <div className={cn(
                                      "w-7 h-7 rounded-xl border-2 flex items-center justify-center transition-all duration-300",
                                      topic.completed 
                                        ? "bg-brand-primary border-brand-primary scale-110 shadow-lg shadow-brand-primary/20" 
                                        : "border-slate-800 group-hover:border-brand-primary"
                                    )}>
                                      {topic.completed && <CheckCircle2 className="w-4 h-4 text-white" />}
                                    </div>
                                    <span className={cn(
                                      "text-base font-medium tracking-tight",
                                      topic.completed ? "text-slate-600 line-through" : "text-slate-200"
                                    )}>
                                      {topic.title}
                                    </span>
                                  </div>
                                  <ChevronRight className="w-5 h-5 text-slate-700 group-hover:text-brand-primary transition-colors" />
                                </div>
                              </div>
                            ))}
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {view === 'quiz' && selectedChapterId && (
            <motion.div key="quiz" {...pageTransition}>
              <QuizView 
                chapterId={selectedChapterId} 
                onComplete={(score) => {
                  updateQuizScore(selectedChapterId, score);
                  setView('dashboard');
                  setSelectedChapterId(null);
                }}
                onExit={() => {
                  setView('dashboard');
                  setSelectedChapterId(null);
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Mobile Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 bg-black/90 backdrop-blur-md border-t border-slate-800 px-8 py-4 pb-10 flex justify-around items-center z-50">
        <NavButton 
          icon={<LayoutDashboard size={24} />} 
          label="Home" 
          active={view === 'dashboard'} 
          onClick={() => setView('dashboard')} 
        />
        <div className="relative">
          <motion.div 
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            className="absolute -top-14 left-1/2 -translate-x-1/2 w-20 h-20 bg-brand-primary rounded-full border-[6px] border-black flex items-center justify-center text-white shadow-2xl shadow-brand-primary/50 group transition-all"
          >
            <BookOpen size={32} onClick={() => setView('syllabus')} className="cursor-pointer" />
          </motion.div>
        </div>
        <NavButton 
          icon={<Zap size={24} />} 
          label="Mastery" 
          active={view === 'syllabus'} 
          onClick={() => setView('syllabus')} 
        />
      </nav>
    </div>
  );
}

function CoverView({ onGetStarted }: { onGetStarted: () => void }) {
  return (
    <div className="min-h-screen bg-black relative overflow-hidden flex flex-col items-center justify-center p-6 text-white">
      {/* Background Ambience */}
      <div className="absolute top-0 left-1/4 w-[500px] h-[500px] bg-blue-600/10 rounded-full blur-[150px]" />
      <div className="absolute bottom-0 right-1/4 w-[500px] h-[500px] bg-blue-900/10 rounded-full blur-[150px]" />

      <div className="max-w-xl w-full relative z-10 text-center space-y-12">
        <motion.div
          initial={{ y: 30, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-8"
        >
          <h1 className="text-5xl sm:text-6xl font-display text-white tracking-tighter leading-tight">
            Light Your Path to <span className="text-brand-primary italic">Excellence.</span>
          </h1>
          
          <p className="text-slate-400 text-base max-w-md mx-auto font-medium leading-relaxed">
            Akshara-Deepa is your personal digital tutor, designed to help SSLC students master their curriculum through precision tracking and smart quizzes.
          </p>
        </motion.div>

        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.8, delay: 0.3 }}
          className="flex justify-center"
        >
          <motion.button
            whileHover={{ scale: 1.05, y: -2 }}
            whileTap={{ scale: 0.95 }}
            onClick={onGetStarted}
            className="w-full sm:w-auto bg-brand-primary text-white px-10 py-4 rounded-2xl font-black uppercase tracking-widest shadow-2xl shadow-blue-500/20 text-sm"
          >
            Get Started
          </motion.button>
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1, delay: 0.6 }}
          className="pt-12 grid grid-cols-3 gap-8 border-t border-white/5"
        >
          <div>
            <p className="text-xl font-display text-white mb-1">100%</p>
            <p className="text-[10px] text-slate-500 uppercase font-black tracking-wider">Accuracy</p>
          </div>
          <div>
            <p className="text-xl font-display text-white mb-1">Smart</p>
            <p className="text-[10px] text-slate-500 uppercase font-black tracking-wider">Tracking</p>
          </div>
          <div>
            <p className="text-xl font-display text-white mb-1">Free</p>
            <p className="text-[10px] text-slate-500 uppercase font-black tracking-wider">Forever</p>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

function LoginView({ onLogin, onBack }: { onLogin: () => void, onBack: () => void }) {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    
    try {
      if (email.trim() === '') throw new Error("Please enter an email address.");
      if (password.length < 6) throw new Error("Password must be at least 6 characters.");
      
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!email.includes('@') && !isSignUp) {
        // Fallback for simple usernames if previously supported, but better to enforce email
      } else if (!emailRegex.test(email)) {
        throw { code: 'auth/invalid-email' };
      }

      if (isSignUp) {
        if (!username.trim()) throw new Error("Please enter your name.");
        await signUpWithEmail(email, password, username);
      } else {
        await loginWithEmail(email, password);
      }
    } catch (err: any) {
      console.error("Auth Error:", err);
      let msg = "Authentication failed.";
      
      if (err.code === 'auth/email-already-in-use') msg = "This email is already registered. Try logging in instead.";
      if (err.code === 'auth/invalid-email') msg = "Please enter a valid email address (e.g., name@example.com).";
      if (err.code === 'auth/weak-password') msg = "Password is too weak. Use at least 6 characters.";
      if (err.code === 'auth/wrong-password' || err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
        msg = "Invalid account details. Please check your email and password, or use the 'Sign Up' tab if you are new.";
      }
      if (err.code === 'auth/operation-not-allowed') {
        msg = "Email/Password sign-in is currently disabled in the project settings. Please use Google Sign-In or contact the teacher.";
      }
      setError(msg || err.message || "An unexpected error occurred.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-black relative overflow-hidden flex items-center justify-center p-4">
      <div className="absolute top-0 -left-20 w-96 h-96 bg-blue-600/20 rounded-full blur-[120px] animate-pulse" />
      <div className="absolute bottom-0 -right-20 w-96 h-96 bg-blue-900/20 rounded-full blur-[120px] animate-pulse delay-1000" />
      
      <div className="max-w-md w-full relative z-10 text-center space-y-8">
        <motion.button
          onClick={onBack}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="flex items-center gap-2 text-slate-500 hover:text-white transition-colors absolute -top-16 left-0"
        >
          <ArrowLeft size={16} />
          <span className="text-xs font-black uppercase tracking-wider">Back</span>
        </motion.button>

        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.6 }}
          className="space-y-6"
        >
          <div className="w-16 h-16 bg-brand-primary rounded-2xl flex items-center justify-center mx-auto shadow-2xl shadow-brand-primary/30 rotate-3">
            <BookOpen className="w-8 h-8 text-white" />
          </div>
          
          <div className="space-y-1">
            <h1 className="text-3xl font-display text-white tracking-tighter">
              {isSignUp ? "Create Account" : "Access your study"}
            </h1>
            <p className="text-slate-500 text-sm">{isSignUp ? "Join the community of toppers" : "Continue from where you left off"}</p>
          </div>
        </motion.div>

        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="bg-slate-900/50 backdrop-blur-xl p-8 rounded-[3rem] border border-white/5 space-y-8 shadow-2xl text-left"
        >
          <div className="flex bg-black/40 p-1.5 rounded-2xl border border-white/5">
            <button 
              onClick={() => { setIsSignUp(false); setError(null); }}
              className={cn(
                "flex-1 py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all",
                !isSignUp ? "bg-slate-800 text-white shadow-lg" : "text-slate-500 hover:text-slate-300"
              )}
            >
              Log In
            </button>
            <button 
              onClick={() => { setIsSignUp(true); setError(null); }}
              className={cn(
                "flex-1 py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all",
                isSignUp ? "bg-slate-800 text-white shadow-lg" : "text-slate-500 hover:text-slate-300"
              )}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            {error && (
              <div className="bg-red-500/10 border border-red-500/20 text-red-500 text-[11px] font-medium p-4 rounded-xl flex flex-col gap-1">
                <span className="font-black uppercase tracking-tighter text-[9px] mb-1">Attention Required</span>
                {error}
              </div>
            )}
            
            <div className="space-y-4">
              {isSignUp && (
                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase text-slate-500 ml-1 tracking-[0.1em]">Student Name</label>
                  <input 
                    type="text" 
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. Raksha Shetty"
                    className="w-full bg-black/40 border border-white/5 rounded-2xl px-5 py-4 text-white text-sm focus:outline-none focus:border-brand-primary/50 transition-colors placeholder:text-slate-700"
                    required
                  />
                </div>
              )}

              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase text-slate-500 ml-1 tracking-[0.1em]">Email Address</label>
                <input 
                  type="email" 
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@example.com"
                  className="w-full bg-black/40 border border-white/5 rounded-2xl px-5 py-4 text-white text-sm focus:outline-none focus:border-brand-primary/50 transition-colors placeholder:text-slate-700"
                  required
                />
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase text-slate-500 ml-1 tracking-[0.1em]">Create Password</label>
                <input 
                  type="password" 
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full bg-black/40 border border-white/5 rounded-2xl px-5 py-4 text-white text-sm focus:outline-none focus:border-brand-primary/50 transition-colors placeholder:text-slate-700"
                  required
                />
              </div>
            </div>

            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              disabled={isSubmitting}
              className="w-full bg-brand-primary text-white py-4 rounded-2xl font-black uppercase tracking-widest shadow-xl shadow-brand-primary/20 disabled:opacity-50 transition-all"
            >
              {isSubmitting ? "Processing..." : (isSignUp ? "Register Now" : "Sign In")}
            </motion.button>
          </form>

          <div className="space-y-6">
            <div className="flex items-center gap-4 text-slate-800">
              <div className="h-px bg-slate-800 flex-1" />
              <span className="text-[10px] font-black uppercase tracking-widest">Or login with</span>
              <div className="h-px bg-slate-800 flex-1" />
            </div>

            <button
              type="button"
              onClick={onLogin}
              className="w-full bg-white/5 text-slate-300 py-4 rounded-2xl flex items-center justify-center gap-3 font-bold hover:bg-white/10 transition-all border border-white/5"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#EA4335" d="M12 5.04c1.94 0 3.68.67 5.05 1.97l3.77-3.77C18.54 1.15 15.48 0 12 0 7.31 0 3.26 2.69 1.25 6.63l4.39 3.41C6.7 7.07 9.13 5.04 12 5.04z" />
                <path fill="#4285F4" d="M23.49 12.27c0-.85-.07-1.66-.21-2.45H12v4.64h6.44c-.28 1.47-1.11 2.71-2.36 3.55l3.69 2.87c2.16-1.99 3.42-4.91 3.42-8.61z" />
                <path fill="#FBBC04" d="M5.64 15.01c-.24-.71-.38-1.47-.38-2.26s.14-1.55.38-2.26L1.25 7.08C.45 8.61 0 10.27 0 12c0 1.73.45 3.39 1.25 4.92l4.39-3.41z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.69-2.87c-1.1.74-2.51 1.18-3.99 1.18-3.07 0-5.67-2.07-6.6-4.88L1.25 17.92C3.26 21.87 7.31 24 12 24z" />
              </svg>
              Google Account
            </button>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1, delay: 0.4 }}
          className="pt-4"
        >
          <p className="text-slate-600 text-xs font-mono uppercase tracking-tighter">Secure Student Portal</p>
        </motion.div>
      </div>
    </div>
  );
}

// --- Subcomponents ---

function NavButton({ icon, label, active, onClick, disabled = false }: { icon: any, label: string, active: boolean, onClick: () => void, disabled?: boolean }) {
  return (
    <motion.button 
      whileHover={{ scale: 1.1 }}
      whileTap={{ scale: 0.9 }}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex flex-col items-center gap-1.5 transition-all text-xs font-black uppercase tracking-widest",
        active ? "text-brand-primary" : "text-slate-600 hover:text-blue-400",
        disabled && "opacity-30 cursor-not-allowed"
      )}
    >
      {icon}
      <span>{label}</span>
      {active && (
        <motion.div 
          layoutId="nav-dot" 
          className="w-1.5 h-1.5 bg-brand-primary rounded-full mt-0.5 shadow-sm shadow-brand-primary/50" 
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 300, damping: 20 }}
        />
      )}
    </motion.button>
  );
}

function QuizView({ chapterId, onComplete, onExit }: { chapterId: string, onComplete: (score: number) => void, onExit: () => void }) {
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [userAnswers, setUserAnswers] = useState<(number | null)[]>([]);
  const [isAnswered, setIsAnswered] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [timeLeft, setTimeLeft] = useState(60);
  const [showResult, setShowResult] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);

  const questions = useMemo(() => {
    return MOCK_QUESTIONS.filter(q => q.chapterId === chapterId).slice(0, 5);
  }, [chapterId]);

  useEffect(() => {
    if (timeLeft <= 0 && !isReviewing) {
      setShowResult(true);
      return;
    }
    if (isReviewing || showResult) return;
    const timer = setInterval(() => setTimeLeft(prev => prev - 1), 1000);
    return () => clearInterval(timer);
  }, [timeLeft, isReviewing, showResult]);

  const handleSelect = (idx: number) => {
    if (isAnswered) return;
    setSelectedOption(idx);
    setIsAnswered(true);
    const newAnswers = [...userAnswers];
    newAnswers[currentIdx] = idx;
    setUserAnswers(newAnswers);
    if (idx === questions[currentIdx].correctAnswer) {
      setCorrectCount(prev => prev + 1);
    }
  };

  const nextQuestion = () => {
    if (currentIdx < questions.length - 1) {
      setCurrentIdx(currentIdx + 1);
      setSelectedOption(null);
      setIsAnswered(false);
    } else {
      setShowResult(true);
    }
  };

  const scorePercentage = Math.round((correctCount / questions.length) * 100);

  if (isReviewing) {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
        <div className="flex items-center justify-between">
          <h3 className="text-2xl font-bold text-white">Review Answers</h3>
          <button onClick={() => setIsReviewing(false)} className="p-2 bg-slate-900 rounded-full hover:bg-slate-800 transition-colors">
            <ChevronRight className="rotate-180" />
          </button>
        </div>
        <div className="space-y-4">
          {questions.map((q, idx) => (
            <div key={q.id} className="bg-slate-900 p-6 rounded-3xl border border-slate-800 space-y-3">
              <p className="text-sm font-bold text-slate-500 uppercase">QUESTION {idx + 1}</p>
              <p className="text-lg font-medium text-white">{q.text}</p>
              <div className="grid grid-cols-1 gap-2">
                {q.options.map((opt, i) => {
                  const isCorrect = i === q.correctAnswer;
                  const wasSelected = userAnswers[idx] === i;
                  return (
                    <div 
                      key={i} 
                      className={cn(
                        "p-3 rounded-xl border text-sm flex items-center justify-between",
                        isCorrect ? "bg-green-950/20 border-green-800 text-green-400" : 
                        wasSelected ? "bg-red-950/20 border-red-800 text-red-400" : 
                        "border-slate-800 text-slate-500"
                      )}
                    >
                      <span>{opt}</span>
                      {isCorrect && <CheckCircle2 size={16} className="text-green-500" />}
                      {wasSelected && !isCorrect && <AlertCircle size={16} className="text-red-500" />}
                    </div>
                  );
                })}
              </div>
              <p className="text-xs text-slate-400 italic bg-slate-800/40 p-3 rounded-2xl">
                Note: {q.explanation}
              </p>
            </div>
          ))}
        </div>
        <button 
          onClick={() => setIsReviewing(false)}
          className="w-full bg-brand-primary text-white py-4 rounded-3xl font-bold hover:bg-brand-secondary transition-colors"
        >
          Back to Results
        </button>
      </motion.div>
    );
  }

  if (showResult) {
    return (
      <motion.div 
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="flex flex-col items-center justify-center text-center p-8 bg-slate-900 rounded-[3rem] shadow-2xl border border-slate-800 min-h-[550px]"
      >
        <div className="w-28 h-28 bg-brand-primary/10 rounded-full flex items-center justify-center mb-8 shadow-inner">
          <Trophy className="w-14 h-14 text-brand-primary" />
        </div>
        <h3 className="text-4xl mb-3 text-white font-display">Mastery Achieved!</h3>
        <p className="text-slate-400 mb-10 font-medium text-lg">You cleared {correctCount} of {questions.length} objectives.</p>
        
        <div className="w-full max-w-xs space-y-6 mb-12">
          <div className="space-y-3">
            <div className="flex justify-between text-xs font-black tracking-widest text-slate-500 uppercase">
              <span>FINAL PRECISION</span>
              <span>{scorePercentage}%</span>
            </div>
            <ProgressBar progress={scorePercentage} color={scorePercentage >= 50 ? 'var(--color-brand-primary)' : 'var(--color-brand-error)'} />
          </div>
        </div>

        <div className="flex flex-col w-full gap-4">
          <motion.button 
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => onComplete(scorePercentage)}
            className="w-full bg-brand-primary text-white py-5 rounded-[2rem] font-black uppercase tracking-widest shadow-2xl shadow-brand-primary/20 transition-all text-sm"
          >
            Update Progress
          </motion.button>
          <div className="flex gap-2 w-full">
            <motion.button 
              whileHover={{ scale: 1.05, backgroundColor: 'rgba(59, 130, 246, 0.1)' }}
              whileTap={{ scale: 0.95 }}
              onClick={() => setIsReviewing(true)}
              className="flex-1 text-brand-primary py-3 font-bold text-sm tracking-tight bg-brand-primary/5 rounded-2xl transition-colors"
            >
              Review Answers
            </motion.button>
            <motion.button 
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={onExit}
              className="flex-1 text-slate-500 py-3 font-bold text-sm tracking-tight transition-colors"
            >
              Close
            </motion.button>
          </div>
        </div>
      </motion.div>
    );
  }

  const q = questions[currentIdx];

  if (!q) {
    return (
      <div className="flex flex-col items-center justify-center text-center p-8 bg-slate-900 rounded-[3rem] shadow-2xl border border-slate-800 min-h-[400px]">
        <div className="w-20 h-20 bg-slate-800 rounded-full flex items-center justify-center mb-6">
          <AlertCircle className="w-10 h-10 text-slate-500" />
        </div>
        <h3 className="text-2xl mb-2 text-white font-display">Under Construction</h3>
        <p className="text-slate-400 mb-8 font-medium">Questions for this chapter are coming soon.</p>
        <motion.button 
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          onClick={onExit}
          className="bg-brand-primary text-white px-8 py-3 rounded-2xl font-bold"
        >
          Go Back
        </motion.button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <motion.button 
          whileHover={{ scale: 1.1, x: -5 }}
          whileTap={{ scale: 0.9 }}
          onClick={onExit} 
          className="p-3 bg-slate-900 rounded-2xl shadow-sm text-slate-500 hover:text-brand-primary transition-colors"
        >
          <ArrowLeft size={20} />
        </motion.button>
        <div className="bg-brand-primary px-6 py-2.5 rounded-full flex items-center gap-3 font-display font-bold text-white shadow-xl shadow-blue-500/20">
          <Timer className="w-5 h-5" />
          <span className="text-lg tabular-nums">
            {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}
          </span>
        </div>
        <div className="text-[10px] font-black text-slate-600 uppercase tracking-[0.3em] font-display">
          LEVEL {currentIdx + 1}/{questions.length}
        </div>
      </div>

      <motion.div 
        key={currentIdx}
        initial={{ x: 50, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        className="bg-slate-900 rounded-[3rem] p-10 border border-slate-800 shadow-xl min-h-[450px] flex flex-col transition-colors"
      >
        <h3 className="text-2xl sm:text-3xl leading-snug mb-12 text-white font-medium">{q.text}</h3>
        
        <div className="grid grid-cols-1 gap-5 flex-1 pb-8">
          {q.options.map((opt, i) => {
            const isSelected = selectedOption === i;
            const isCorrect = i === q.correctAnswer;
            const showCorrect = isAnswered && isCorrect;
            const showWrong = isAnswered && isSelected && !isCorrect;

            return (
              <motion.button
                key={i}
                variants={itemVariants}
                whileHover={!isAnswered ? { scale: 1.02 } : {}}
                whileTap={!isAnswered ? { scale: 0.98 } : {}}
                disabled={isAnswered}
                onClick={() => handleSelect(i)}
                className={cn(
                  "p-6 rounded-[2rem] border-2 text-left font-bold transition-all flex items-center justify-between group",
                  !isAnswered && "border-slate-800 bg-slate-800/30 hover:border-brand-primary hover:bg-slate-800/60 text-slate-300",
                  showCorrect && "border-green-500 bg-green-950/20 text-green-400",
                  showWrong && "border-red-500 bg-red-950/20 text-brand-error",
                  isSelected && !isAnswered && "border-brand-primary bg-brand-primary/10"
                )}
              >
                <div className="flex items-center gap-4">
                  <span className={cn(
                    "w-8 h-8 rounded-full border flex items-center justify-center text-xs font-black uppercase transition-colors",
                    isSelected ? "bg-brand-primary border-brand-primary text-white" : "border-slate-700 text-slate-500 group-hover:border-brand-primary group-hover:text-brand-primary"
                  )}>
                    {String.fromCharCode(65 + i)}
                  </span>
                  <span className="text-lg tracking-tight">{opt}</span>
                </div>
                {showCorrect && <CheckCircle2 className="w-6 h-6 animate-in zoom-in duration-300" />}
                {showWrong && <AlertCircle className="w-6 h-6 animate-in shake duration-300" />}
              </motion.button>
            );
          })}
        </div>

        {isAnswered && (
          <motion.div 
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="pt-10 border-t border-slate-800 flex items-center justify-between"
          >
            <div className="flex-1 mr-6">
              <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-2">WISDOM BITS</p>
              <p className="text-sm text-slate-400 leading-relaxed font-medium italic">"{q.explanation}"</p>
            </div>
            <motion.button 
              whileHover={{ scale: 1.1, x: 5 }}
              whileTap={{ scale: 0.9 }}
              onClick={nextQuestion}
              className="bg-brand-primary p-6 rounded-full text-white shadow-2xl shadow-brand-primary/30 transition-all"
            >
              <ChevronRight size={28} />
            </motion.button>
          </motion.div>
        )}
      </motion.div>
    </div>
  );
}