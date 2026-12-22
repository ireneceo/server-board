'use strict';
const fs = require('fs');

const PATHS = ['/', '/var/lib/mysql'];
const LEVELS = [{ at: 95, key: 'full' }, { at: 90, key: 'crit' }, { at: 80, key: 'warn' }];
const CLEAR_BELOW = 78;
const RANK = { none: 0, warn: 1, crit: 2, full: 3 };

/** 경로들 재기 — 같은 디스크(dev)는 한 줄로 묶음 · 못 재는 경로는 건너뜀 */
function measure(paths, fsx) {
  const F = fsx || fs, out = [];
  for (const p of paths || PATHS) {
    let s, dev;
    try { s = F.statfsSync(p); dev = F.statSync(p).dev; } catch (_) { continue; }
    if (!s || !s.blocks) continue;
    const size = s.blocks * s.bsize, free = s.bfree * s.bsize, avail = s.bavail * s.bsize, used = size - free;
    const pct = Math.round((used / (used + avail)) * 1000) / 10;   // df 와 같은 셈(root 예약분 뺀 기준)
    const same = out.find((x) => x.dev === dev);
    if (same) { same.paths.push(p); continue; }
    out.push({ dev, paths: [p], pct, used, avail, size });
  }
  return out;
}

function levelOf(pct) { for (const l of LEVELS) if (pct >= l.at) return l.key; return 'none'; }

/** 무엇을 할지 — prev = 지난 기록 { level, fired } · 돌려줌 { act: 'post'|'clear'|'none', level } */
function decide(prev, pct) {
  const p = prev || {}, lv = levelOf(pct);
  if (pct < CLEAR_BELOW) return { act: p.fired ? 'clear' : 'none', level: 'none' };
  if (lv === 'none') return { act: 'none', level: p.level || 'none' };   // 78~80 — 그대로 둠
  if (RANK[lv] > RANK[p.fired || 'none']) return { act: 'post', level: lv };
  return { act: 'none', level: lv };
}

const GB = (b) => (b / 1073741824).toFixed(b >= 10 * 1073741824 ? 0 : 1) + 'G';

/** du -x -d2 -k 출력 → 큰 것 위 5개(2단 경로 · 1G 넘는 것) + 읽을 수 없는 몫 */
function bigList(duOut, usedBytes) {
  const rows = String(duOut || '').split('\n').map((l) => l.match(/^(\d+)\s+(\/.*)$/)).filter(Boolean).map((m) => ({ kb: Number(m[1]), p: m[2] }));
  const root = rows.find((r) => r.p === '/');
  const deep = rows.filter((r) => r.p.split('/').length === 3 && r.kb >= 1048576).sort((a, b) => b.kb - a.kb).slice(0, 5);
  const list = deep.map((r) => ({ path: r.p, bytes: r.kb * 1024 }));
  const hidden = root && usedBytes ? usedBytes - root.kb * 1024 : 0;
  return { list, hidden: hidden > 2 * 1073741824 ? hidden : 0 };
}

/** 알림 글 — K(ko,en) · d = measure 한 줄 · big = bigList 또는 null */
function askText(K, d, level, big) {
  const where = d.paths.join(' · ');
  const lvKo = level === 'full' ? '곧 가득' : level === 'crit' ? '위험' : '주의', lvEn = level === 'full' ? 'almost full' : level === 'crit' ? 'critical' : 'warning';
  const title = K('개발서버 디스크 ' + Math.round(d.pct) + '% — ' + lvKo + ' (남은 ' + GB(d.avail) + ')', 'Dev server disk ' + Math.round(d.pct) + '% — ' + lvEn + ' (' + GB(d.avail) + ' left)');
  const lines = [];
  if (big && big.list.length) lines.push(K('큰 곳: ', 'Biggest: ') + big.list.map((x) => x.path + ' ' + GB(x.bytes)).join(' · '));
  if (big && big.hidden) lines.push(K('읽을 수 없는 곳(주로 /var/lib/mysql — MySQL 데이터·binlog) 약 ', 'Unreadable (mostly /var/lib/mysql — MySQL data and binlogs) about ') + GB(big.hidden));
  if (!big) lines.push(K('큰 곳은 아직 못 셈(du 실패·시간 초과)', 'Could not size folders yet (du failed or timed out)'));
  const question = K(
    where + ' 사용률 ' + d.pct + '% · 남은 ' + GB(d.avail) + ' / ' + GB(d.size) + '.\n' + lines.map((l) => '· ' + l).join('\n') + '\n\n' +
      '가득 차면 MySQL·빌드·작업방이 멈춰요. 12-20 에는 MySQL binlog(WorkApp 스테이징 복원)가 하루 88G 를 쌓아 100% 가 됐어요.\n' +
      '· MySQL 크기 보기(서버 창):\n```\nsudo du -sh /var/lib/mysql; sudo ls /var/lib/mysql | grep -c binlog\n```\n' +
      '· binlog 가 원인이면(서버 창):\n```\nsudo mysql -e "PURGE BINARY LOGS BEFORE NOW() - INTERVAL 1 DAY"\n```\n' +
      '· 그 밖이면 큰 곳의 솔루션 방에 정리를 맡기세요. 78% 밑으로 내려가면 이 알림은 저절로 빠져요.\n\n' +
      '**큰 곳을 보고 정리할 곳을 정해 주실래요?**',
    where + ' is ' + d.pct + '% used · ' + GB(d.avail) + ' of ' + GB(d.size) + ' left.\n' + lines.map((l) => '· ' + l).join('\n') + '\n\n' +
      'When the disk fills, MySQL, builds and sessions stop.\n' +
      '· MySQL size (server window):\n```\nsudo du -sh /var/lib/mysql; sudo ls /var/lib/mysql | grep -c binlog\n```\n' +
      '· If binlogs are the cause (server window):\n```\nsudo mysql -e "PURGE BINARY LOGS BEFORE NOW() - INTERVAL 1 DAY"\n```\n' +
      '· Otherwise ask the owning project session to clean up. This alert clears by itself below 78%.\n\n' +
      '**Will you look at the biggest folders and choose what to clean up?**');
  const recommend = big && big.hidden && big.list.every((x) => x.bytes < big.hidden)
    ? K('MySQL 쪽이 가장 커요 — binlog 정리부터(위 PURGE 한 줄)', 'MySQL is the biggest — purge binlogs first (the PURGE line above)')
    : K('가장 큰 곳의 솔루션 방에 정리를 맡기기', 'Ask the session that owns the biggest folder to clean up');
  return { title, question, recommend };
}

module.exports = { PATHS, CLEAR_BELOW, measure, levelOf, decide, bigList, askText, GB };
