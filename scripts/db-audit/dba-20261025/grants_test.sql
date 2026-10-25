\set ON_ERROR_STOP off
insert into users(id,email,"fullName","updatedAt") values
 ('00000000-0000-0000-0000-000000000001','req@x.test','Requester',now()),
 ('00000000-0000-0000-0000-000000000002','app@x.test','Approver',now()),
 ('00000000-0000-0000-0000-000000000003','stu@x.test','Student',now());
\echo T1 valid draft insert
insert into student_wallet_grants(id,"requestedById","businessKey",fingerprint,audience,"amountMinor","totalMinor","recipientCount",kind,reason,reference,"expiresAt")
 values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','k1','f','SELECTED',1000,1000,1,'GIFT','r','ref',now()+interval '1 day');
\echo T2 amount>100000 must fail
insert into student_wallet_grants(id,"requestedById",fingerprint,audience,"amountMinor","totalMinor","recipientCount",kind,reason,reference,"expiresAt")
 values (gen_random_uuid(),'00000000-0000-0000-0000-000000000001','f','SELECTED',100001,100001,1,'GIFT','r','ref',now());
\echo T3 total mismatch must fail
insert into student_wallet_grants(id,"requestedById",fingerprint,audience,"amountMinor","totalMinor","recipientCount",kind,reason,reference,"expiresAt")
 values (gen_random_uuid(),'00000000-0000-0000-0000-000000000001','f','SELECTED',100,999,1,'GIFT','r','ref',now());
\echo T4 recipient = requester must fail
insert into student_wallet_grant_recipients(id,"grantId","userId","fullName",email) values (gen_random_uuid(),'10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','n','e');
\echo T5 valid recipient
insert into student_wallet_grant_recipients(id,"grantId","userId","fullName",email) values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','n','e');
\echo T6 self approval must fail
update student_wallet_grants set status='APPROVED',"approvedById"='00000000-0000-0000-0000-000000000001',"approvedAt"=now() where id='10000000-0000-0000-0000-000000000001';
\echo T7 independent approval ok
update student_wallet_grants set status='APPROVED',"approvedById"='00000000-0000-0000-0000-000000000002',"approvedAt"=now() where id='10000000-0000-0000-0000-000000000001';
\echo T8 mutate amount after approval must fail
update student_wallet_grants set "amountMinor"=2000,"totalMinor"=2000 where id='10000000-0000-0000-0000-000000000001';
\echo T9 add recipient after DRAFT must fail
insert into student_wallet_grant_recipients(id,"grantId","userId","fullName",email) values (gen_random_uuid(),'10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','n','e2');
\echo T10 delete grant must fail
delete from student_wallet_grants where id='10000000-0000-0000-0000-000000000001';
\echo T11 complete recipient without journal must fail
update student_wallet_grant_recipients set status='COMPLETED',"completedAt"=now() where id='20000000-0000-0000-0000-000000000001';
\echo T12 revoke approval must fail
update student_wallet_grants set "approvedAt"=null,"approvedById"=null,status='PENDING' where id='10000000-0000-0000-0000-000000000001';
