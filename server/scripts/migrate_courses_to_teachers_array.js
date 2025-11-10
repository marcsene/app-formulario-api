/**
 * One-time migration script:
 * - Converts Course documents that have `teacher` (single) to `teachers` (array)
 * - Leaves existing `teachers` arrays untouched
 * Usage: node server/scripts/migrate_courses_to_teachers_array.js
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', 'config.env') });
const mongoose = require('mongoose');
const Course = require('../models/Course');

const MONGO_URI = process.env.MONGO_URI || process.env.MONGO_DB_URI || 'mongodb://localhost:27017/coevia';

async function run() {
  await mongoose.connect(MONGO_URI);
  console.log('Connected to DB');
  const cursor = Course.find().cursor();
  let updated = 0;
  for (let doc = await cursor.next(); doc != null; doc = await cursor.next()) {
    if (doc.teacher && (!doc.teachers || doc.teachers.length === 0)) {
      doc.teachers = [doc.teacher];
      // remove deprecated field if present
      doc.teacher = undefined;
      await doc.save();
      updated++;
      console.log('Updated course', doc._id.toString());
    }
  }
  console.log('Done. Updated', updated, 'courses.');
  await mongoose.disconnect();
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
