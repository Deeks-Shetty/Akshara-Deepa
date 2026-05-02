/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Merges Tailwind classes with clsx
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export enum SubjectType {
  SCIENCE = 'Science',
  MATHEMATICS = 'Mathematics',
  SOCIAL_STUDIES = 'Social Studies',
}

export interface Topic {
  id: string;
  title: string;
  completed: boolean;
}

export interface Chapter {
  id: string;
  title: string;
  topics: Topic[];
  masteryScore: number; // 0-100 based on quizzes
  isGapArea: boolean; // masteryScore < 50
}

export interface Subject {
  type: SubjectType;
  chapters: Chapter[];
  color: string;
}

export interface Question {
  id: string;
  chapterId: string;
  text: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
}

export interface UserProgress {
  subjects: Subject[];
  dailyGoal: number; // topics per day
  dailyGoalProgress: number;
  streak: number;
  lastActive: string; // ISO date
  quizHistory: {
    id: string;
    chapterId: string;
    score: number;
    date: string;
  }[];
}
