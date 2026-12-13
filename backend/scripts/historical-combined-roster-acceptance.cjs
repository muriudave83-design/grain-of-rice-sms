// Focused acceptance of the changed historical combined-roster reader only.
const assert=require('node:assert/strict'),fs=require('node:fs');
assert.equal(process.env.DATABASE_URL,'postgresql://portal_test@127.0.0.1:55496/grain_history_group_acceptance_20261211');
require('ts-node/register/transpile-only');const {PrismaClient}=require('@prisma/client');const {getCombinedRoster}=require('../src/services/combinedTeachingGroup.service');const db=new PrismaClient();
(async()=>{const identity=await db.$queryRawUnsafe("SELECT current_database() AS db,current_setting('data_directory') AS directory,system_identifier::text AS cluster FROM pg_control_system()");assert.equal(identity[0].db,'grain_history_group_acceptance_20261211');assert.equal(identity[0].cluster,'7717883036705926092');assert.match(identity[0].directory,/GrainOfRice.*student-portal-acceptance-20261211/);assert.equal(await db.student.count(),0);
 const {randomBytes}=require('node:crypto'),password=randomBytes(40).toString('hex');
 const teacher=await db.user.create({data:{name:'Synthetic Historical Teacher',email:'history-original@example.invalid',role:'TEACHER',password,mustChangePassword:false}}),replacement=await db.user.create({data:{name:'Synthetic New Teacher',email:'history-new@example.invalid',role:'TEACHER',password,mustChangePassword:false}});
 const destination=await db.class.create({data:{name:'Synthetic New Placement'}}),group=await db.teachingGroup.create({data:{name:'Synthetic historical combined group'}}),period=await db.teachingGroupPeriod.create({data:{teachingGroupId:group.id,name:'Term 3',academicYear:'2026'}});
 for(let index=1;index<=2;index++){
 const c=await db.class.create({data:{name:'Synthetic Original Lane '+index}}),subject=await db.subject.create({data:{name:'Synthetic Language '+index}}),cs=await db.classSubject.create({data:{classId:c.id,subjectId:subject.id}});
 const term=await db.term.create({data:{classId:c.id,name:'Term 3',academicYear:'2026',startDate:new Date('2026-09-01'),endDate:new Date('2026-12-01'),isActive:false,isLocked:true}});
 const old=await db.teacherSubject.create({data:{classId:c.id,subjectId:subject.id,teacherId:teacher.id,isActive:false}}),newGrant=await db.teacherSubject.create({data:{classId:c.id,subjectId:subject.id,teacherId:replacement.id,isActive:true}});
 const lane=await db.teachingGroupClass.create({data:{teachingGroupId:group.id,classSubjectId:cs.id}});
 await db.teachingGroupMember.create({data:{teachingGroupClassId:lane.id,teacherSubjectId:old.id,isAssignmentOwner:true}});await db.teachingGroupMember.create({data:{teachingGroupClassId:lane.id,teacherSubjectId:newGrant.id,isAssignmentOwner:false}});
 await db.teachingGroupTerm.create({data:{teachingGroupClassId:lane.id,teachingGroupPeriodId:period.id,termId:term.id}});
 const pupil=await db.student.create({data:{firstName:'Synthetic',lastName:'Moved pupil '+index,admissionNo:'HISTORY-LANE-'+index,classId:destination.id}});
 await db.studentClassEnrollment.create({data:{studentId:pupil.id,classId:c.id,classNameSnapshot:c.name,academicYear:'2026',startedAt:new Date('2026-01-01'),endedAt:new Date('2026-12-11'),status:'HISTORICAL',source:'SYNTHETIC_ACCEPTANCE'}});
 await db.assignment.create({data:{teacherSubjectId:old.id,termId:term.id,title:'Original lane ownership evidence',isLocked:true,maxPoints:100}});
 }
 const roster=await getCombinedRoster(db,group.id,teacher.id,period.id);assert.equal(roster.readOnly,true);assert.deepEqual(roster.sections.map(s=>s.students.length),[1,1]);assert.ok(roster.sections.every(s=>s.students[0].classId===destination.id));
 await assert.rejects(getCombinedRoster(db,group.id,replacement.id,period.id),e=>e.status===403);
 const results={result:'PASS',checks:['Original combined lanes retain moved pupils under original class/term','Former teacher retains read-only access; replacement without original term evidence denied'],identity:identity[0],count:2};fs.writeFileSync('../engineering-evidence/historical-combined-roster-results.json',JSON.stringify(results,null,2));console.log('HISTORICAL_COMBINED_PASS',2);
})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
