/**
 * Script para crear datos de ejemplo (idempotente).
 * - Usuarios: 1 admin, 2 docentes, 3 estudiantes
 * - Curso: 'Introducción a Programación' con una sección '001-D'
 * - Section document con gradebook demo
 *
 * Uso: node server/scripts/create_demo_data.js
 * Asegúrate de tener MONGO_URI en .env o variable de entorno.
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env') });

const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const User = require('../models/User');
const Course = require('../models/Course');
const Section = require('../models/Section');

const MONGO_URI = process.env.MONGO_URI || process.env.MONGO_DB_URI || 'mongodb://localhost:27017/coevia';

async function ensureUser({ nombre, apellido, rut, correo, perfil, password, ramos }){
  let user = await User.findOne({ correo }).exec();
  if (user) {
    console.log(`User exists: ${correo}`);
    return user;
  }
  const hashed = await bcrypt.hash(password, 10);
  user = new User({ nombre, apellido, rut, correo, perfil, password: hashed, ramos: ramos || [] });
  await user.save();
  console.log(`Created user: ${correo}`);
  return user;
}

async function main(){
  console.log('Connecting to', MONGO_URI);
  await mongoose.connect(MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true });

  // Create users
  const admin = await ensureUser({ nombre: 'Admin', apellido: 'Sistema', rut: '11111111-1', correo: 'admin@admin.cl', perfil: 'Administrador', password: 'AdminPass1' });

  const teacher1 = await ensureUser({ nombre: 'Ana', apellido: 'Gonzalez', rut: '22222222-2', correo: 'ana@duoc.profesor.cl', perfil: 'Docente', password: 'TeacherPass1', ramos: ['Introducción a Programación'] });
  const teacher2 = await ensureUser({ nombre: 'Luis', apellido: 'Martinez', rut: '33333333-3', correo: 'luis@duoc.profesor.cl', perfil: 'Docente', password: 'TeacherPass1', ramos: ['Algoritmos'] });

  const student1 = await ensureUser({ nombre: 'Pedro', apellido: 'Soto', rut: '44444444-4', correo: 'pedro@duocuc.cl', perfil: 'Estudiante', password: 'StudentPass1' });
  const student2 = await ensureUser({ nombre: 'María', apellido: 'Lopez', rut: '55555555-5', correo: 'maria@duocuc.cl', perfil: 'Estudiante', password: 'StudentPass1' });
  const student3 = await ensureUser({ nombre: 'Diego', apellido: 'Rojas', rut: '66666666-6', correo: 'diego@duocuc.cl', perfil: 'Estudiante', password: 'StudentPass1' });

  // Create or find course
  const courseTitle = 'Introducción a Programación';
  let course = await Course.findOne({ title: new RegExp('^' + courseTitle + '$', 'i') }).exec();
  if (!course) {
    course = new Course({ title: courseTitle, teachers: [teacher1._id], students: [student1._id, student2._id, student3._id], sections: [{ code: '001-D', students: [student1._id, student2._id, student3._id], createdAt: new Date() }] });
    await course.save();
    console.log('Created course:', courseTitle);
  } else {
    console.log('Course exists:', courseTitle);
    // ensure teacher and students present
    course.teachers = Array.from(new Set([...(course.teachers || []).map(String), String(teacher1._id)])).map(id=>mongoose.Types.ObjectId(id));
    const currentStudents = (course.students||[]).map(String);
    [student1, student2, student3].forEach(s=>{ if (!currentStudents.includes(String(s._id))) course.students.push(s._id); });
    // ensure section exists
    const hasSection = (course.sections||[]).some(s=>s.code==='001-D');
    if (!hasSection) course.sections.push({ code: '001-D', students: [student1._id, student2._id, student3._id], createdAt: new Date() });
    await course.save();
    console.log('Updated course with teachers/students/section.');
  }

  // Create Section document matching the embedded section (idempotent)
  const secCode = '001-D';
  let section = await Section.findOne({ course: course._id, code: secCode }).exec();
  if (!section) {
    section = new Section({ course: course._id, code: secCode, title: `${courseTitle} - ${secCode}`, teachers: [teacher1._id], students: [student1._id, student2._id, student3._id], gradebook: [
      { student: student1._id, evaluations: [ { label: 'Unidad 1 - Tarea', scorePercent: 85, finalScore: 6.2, feedback: 'Buen trabajo', published: true, publishedAt: new Date() } ] },
      { student: student2._id, evaluations: [ { label: 'Unidad 1 - Tarea', scorePercent: 72, finalScore: 5.3, feedback: 'Revisar puntos 2 y 3', published: true, publishedAt: new Date() } ] },
      { student: student3._id, evaluations: [ { label: 'Unidad 1 - Tarea', scorePercent: 60, finalScore: 4.6, feedback: 'Faltó profundidad', published: false } ] },
    ] });
    await section.save();
    console.log('Created Section document for', secCode);
  } else {
    console.log('Section document exists for', secCode);
  }

  console.log('\nDemo data created/ensured. Summary:');
  console.log(' Admin:', admin.correo);
  console.log(' Teachers:', teacher1.correo, ',', teacher2.correo);
  console.log(' Students:', student1.correo, ',', student2.correo, ',', student3.correo);
  console.log(' Course:', course.title);
  console.log(' Section:', section.code, 'id=', section._id.toString());

  await mongoose.disconnect();
}

main().catch(err=>{ console.error('Error creating demo data', err); process.exit(1); });
