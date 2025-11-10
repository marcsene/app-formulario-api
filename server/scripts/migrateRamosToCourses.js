/**
 * Script: migrate ramos stored as strings in User.ramos into a separate Course collection.
 * Usage: node scripts/migrateRamosToCourses.js
 * It will:
 *  - connect to DB using server/config.env
 *  - for each user with perfil === 'Docente' and ramos array, create Course documents (unique by normalized title)
 *  - add teacher reference and leave students empty
 *  - optionally remove ramos from users after migration (controlled by REMOVE_AFTER flag)
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', 'config.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  console.error('MONGO_URI not set in config.env');
  process.exit(1);
}

function normalizeTitle(t) {
  return t.trim().toLowerCase().replace(/\s+/g, ' ');
}

async function run() {
  await mongoose.connect(MONGO_URI);
  console.log('Connected to DB');

  const docs = await User.find({ perfil: 'Docente', ramos: { $exists: true, $ne: [] } });
  console.log('Found', docs.length, 'docentes with ramos');

  const created = [];
  for (const d of docs) {
    for (const raw of d.ramos) {
      const title = raw.trim();
      if (!title) continue;
      const norm = normalizeTitle(title);
      // find existing course by normalized title and teacher
      let existing = await Course.findOne({ teacher: d._id, title: new RegExp('^' + title + '$', 'i') });
      if (!existing) {
        const c = new Course({ title, teacher: d._id });
        await c.save();
        created.push(c);
        console.log('Created course', title, 'for teacher', d.correo);
      } else {
        console.log('Course already exists:', title, 'for teacher', d.correo);
      }
    }
  }

  const REMOVE_AFTER = false; // set true if you want to remove ramos from users after migration
  if (REMOVE_AFTER) {
    for (const d of docs) {
      d.ramos = [];
      await d.save();
    }
    console.log('Cleared ramos field from users');
  }

  console.log('Migration completed. Created', created.length, 'courses.');
  await mongoose.disconnect();
}

run().catch((err) => { console.error(err); process.exit(1); });
