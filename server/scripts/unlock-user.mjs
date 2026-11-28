import mongoose from 'mongoose';
import { config as loadEnv } from 'dotenv';
import { resolve } from 'path';

loadEnv({ path: resolve(process.cwd(), '../.env') });
loadEnv({ path: resolve(process.cwd(), '.env') });

const arg = (process.argv[2] || '').toLowerCase();
const unlockAll = arg === '--all' || arg === 'all';
const email = unlockAll ? null : arg || 'dhuna@starmediainfluencer.com';
const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('MONGODB_URI missing');
  process.exit(1);
}

await mongoose.connect(uri);
const users = mongoose.connection.db.collection('users');

const filter = unlockAll
  ? {
      $or: [{ status: 'locked' }, { lockUntil: { $exists: true, $ne: null } }, { failedAttempts: { $gt: 0 } }],
    }
  : { email: { $regex: `^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } };

const before = await users.find(filter, { projection: { email: 1, status: 1, failedAttempts: 1, lockUntil: 1, role: 1 } }).toArray();

if (!before.length && !unlockAll) {
  const hint = email.split('@')[0];
  const candidates = await users
    .find({ email: { $regex: hint, $options: 'i' } }, { projection: { email: 1, status: 1, failedAttempts: 1, lockUntil: 1 } })
    .limit(20)
    .toArray();
  console.error(`User not found: ${email}`);
  console.error('Candidates:', JSON.stringify(candidates, null, 2));
  const locked = await users
    .find({ status: 'locked' }, { projection: { email: 1, status: 1, lockUntil: 1, failedAttempts: 1 } })
    .toArray();
  console.error('Currently locked:', JSON.stringify(locked, null, 2));
  await mongoose.disconnect();
  process.exit(1);
}

const result = await users.updateMany(filter, {
  $set: { status: 'active', failedAttempts: 0 },
  $unset: { lockUntil: 1 },
});

const after = await users.find(
  unlockAll ? { email: { $in: before.map((u) => u.email) } } : filter,
  { projection: { email: 1, status: 1, failedAttempts: 1, lockUntil: 1 } }
).toArray();

console.log(
  JSON.stringify(
    {
      mode: unlockAll ? 'all-locked' : email,
      matched: result.matchedCount,
      modified: result.modifiedCount,
      before,
      after,
    },
    null,
    2
  )
);

await mongoose.disconnect();
