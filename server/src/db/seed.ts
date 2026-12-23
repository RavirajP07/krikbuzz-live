import type { MatchRecord } from '../types.js';
import { config } from '../config.js';
import type { Database } from './types.js';
import { hashPassword } from '../services/auth.js';

export function buildDemoMatch(): MatchRecord {
  return {
    id: 'demo',
    title: 'India Blue vs Bharat Titans',
    subtitle: `India AI Open Cup · T${config.demoOversPerInnings} Blitz`,
    venue: 'M. Chinnaswamy Arena, Bengaluru',
    format: `T${config.demoOversPerInnings}`,
    oversPerInnings: config.demoOversPerInnings,
    status: 'live',
    currentCycle: 1,
    createdAt: new Date().toISOString(),
    teamA: {
      code: 'IND',
      name: 'India Blue',
      color: '#38BDF8',
      players: [
        { id: 'ind-1', name: 'Aarav Sharma', shortName: 'A. Sharma', role: 'batter' },
        { id: 'ind-2', name: 'Rohan Gill', shortName: 'R. Gill', role: 'batter' },
        { id: 'ind-3', name: 'Vikram Kohli', shortName: 'V. Kohli', role: 'batter' },
        { id: 'ind-4', name: 'Kabir Iyer', shortName: 'K. Iyer', role: 'batter' },
        { id: 'ind-5', name: 'Dhruv Pant', shortName: 'D. Pant', role: 'keeper' },
        { id: 'ind-6', name: 'Hardik Rao', shortName: 'H. Rao', role: 'allrounder' },
        { id: 'ind-7', name: 'Arjun Jadeja', shortName: 'A. Jadeja', role: 'allrounder' },
        { id: 'ind-8', name: 'Siddharth Verma', shortName: 'S. Verma', role: 'bowler' },
        { id: 'ind-9', name: 'Neeraj Bumrah', shortName: 'N. Bumrah', role: 'bowler' },
        { id: 'ind-10', name: 'Pranav Shami', shortName: 'P. Shami', role: 'bowler' },
        { id: 'ind-11', name: 'Yash Kuldeep', shortName: 'Y. Kuldeep', role: 'bowler' },
      ],
    },
    teamB: {
      code: 'BHR',
      name: 'Bharat Titans',
      color: '#F59E0B',
      players: [
        { id: 'bhr-1', name: 'Devansh Nair', shortName: 'D. Nair', role: 'batter' },
        { id: 'bhr-2', name: 'Karthik Reddy', shortName: 'K. Reddy', role: 'batter' },
        { id: 'bhr-3', name: 'Ishaan Patel', shortName: 'I. Patel', role: 'keeper' },
        { id: 'bhr-4', name: 'Surya Joshi', shortName: 'S. Joshi', role: 'batter' },
        { id: 'bhr-5', name: 'Rishi Desai', shortName: 'R. Desai', role: 'allrounder' },
        { id: 'bhr-6', name: 'Kunal Menon', shortName: 'K. Menon', role: 'allrounder' },
        { id: 'bhr-7', name: 'Tanmay Bhat', shortName: 'T. Bhat', role: 'allrounder' },
        { id: 'bhr-8', name: 'Aniket Siraj', shortName: 'A. Siraj', role: 'bowler' },
        { id: 'bhr-9', name: 'Harsh Chahar', shortName: 'H. Chahar', role: 'bowler' },
        { id: 'bhr-10', name: 'Varun Ashwin', shortName: 'V. Ashwin', role: 'bowler' },
        { id: 'bhr-11', name: 'Keshav Arshdeep', shortName: 'K. Arshdeep', role: 'bowler' },
      ],
    },
  };
}

export async function seedDatabase(db: Database): Promise<void> {
  // Always ensure demo match exists
  const existingDemo = await db.getMatch('demo');
  if (!existingDemo) {
    await db.upsertMatch(buildDemoMatch());
  }

  // Seed default admin account
  const existingAdmin = await db.findUserByEmail(config.seedAdminEmail);
  if (!existingAdmin) {
    await db.createUser({
      id: 'user-admin-seed',
      email: config.seedAdminEmail,
      name: 'Match Admin',
      role: 'admin',
      passwordHash: hashPassword(config.seedAdminPassword),
    });
  }

  // Seed default fan account
  const existingFan = await db.findUserByEmail(config.seedFanEmail);
  if (!existingFan) {
    await db.createUser({
      id: 'user-fan-seed',
      email: config.seedFanEmail,
      name: 'Aanya (Fan)',
      role: 'fan',
      passwordHash: hashPassword(config.seedFanPassword),
    });
  }
}
