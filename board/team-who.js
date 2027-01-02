'use strict';
const fs = require('fs');
const TEAM_ROLES = ['owner', 'reviewer', 'member', 'viewer'];   // reviewer = 중간 컨펌자 — member 권한 + 맡은 솔루션의 «보통» 끝난 일 중간 확인·남의 방 답하기
const TEAM_JOBS = ['developer', 'designer', 'planner', 'qa', 'marketer', 'ops', 'other'];
const cleanTitle = (x) => String(x || '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029<>\[\]]/g, '').trim().slice(0, 20);   // 직책 — 작업방 머리글 괄호·화면을 못 깨게
/** 설정의 사람 한 줄 → 정리된 사람 칸 */
function person(m) {
  return {
    user: String((m && m.user) || '').trim().slice(0, 32),
    name: String((m && (m.name || m.user)) || '').trim().slice(0, 40),
    role: TEAM_ROLES.includes(m && m.role) ? m.role : 'member',   // 'designer'(예전)·모르는 값 → member (보기만보다 넓어지지 않음: 예전 designer = member 와 같은 권한이었음)
    job: TEAM_JOBS.includes(m && m.job) ? m.job : (m && m.role === 'designer' ? 'designer' : ''),
    title: cleanTitle(m && m.title),
    projects: Array.isArray(m && m.projects) ? m.projects.map((x) => String(x).slice(0, 40)).slice(0, 50) : [],
    tailscale: String((m && m.tailscale) || '').trim().toLowerCase().slice(0, 120),
    active: !(m && m.active === false),   // 끄면 로그인·접속이 바로 막힌다(지운 것과 달리 설정은 남음)
  };
}
const valid = (m) => /^[a-z_][a-z0-9_.-]{0,31}$/.test(m.user) || /@/.test(m.tailscale);
/** 로그인 아이디 — 서버 계정이 있으면 그 이름, 없으면(사설망만) 사설망 계정 */
const loginIdOf = (m) => String((m && (m.user || m.tailscale)) || '').toLowerCase();
function memberOf(m) { return { role: m.role, job: m.job || '', title: m.title || '', user: loginIdOf(m), name: m.name || m.user || m.tailscale, projects: m.role === 'owner' ? ['*'] : m.projects }; }
/** 로그인 아이디 → 지금 역할 · 없거나 꺼졌으면 null — members 는 person() 을 지난 것 */
function personIn(members, id, ownerId, ownerName) {
  id = String(id || '').trim().toLowerCase();
  if (!id) return null;
  if (id === ownerId) return { role: 'owner', user: ownerId, name: ownerName, projects: ['*'] };
  const m = members.find((x) => loginIdOf(x) === id);
  return m && m.active ? memberOf(m) : null;
}
const canSee = (who, key) => !!who && (who.projects.includes('*') || who.projects.includes(key));
/** 서버 계정 번호 → 이름 (못 찾으면 'uid<번호>') */
function userName(uid) {
  try { for (const l of fs.readFileSync('/etc/passwd', 'utf8').split('\n')) { const f = l.split(':'); if (f.length > 3 && Number(f[2]) === uid) return f[0]; } } catch (_) { /* /etc/passwd 없음 */ }
  return 'uid' + uid;
}
/** 최종 컨펌자의 로그인 아이디 — 계정이 갈렸으면 주인 계정, 아니면 상황판을 돌리는 계정 */
const ownerIdOf = (acct, uid) => String(acct.SPLIT ? acct.OWNER_ACCOUNT : userName(uid)).toLowerCase();
module.exports = { TEAM_ROLES, TEAM_JOBS, cleanTitle, person, valid, loginIdOf, memberOf, personIn, canSee, userName, ownerIdOf };
