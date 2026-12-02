// Removal proposals for lesson materials (D6).
// The scanner and Claude Code add proposals; an administrator decides each one.
// Nothing is removed until a proposal is approved, and nothing is published
// while a proposal is still undecided.

export const actions = {
  mask: '해당 부분을 가림',
  'exclude-page': '쪽을 공개하지 않음',
  'replace-page': '쪽을 빈 안내 화면으로 바꿈',
};

export const kinds = {
  email: '이메일 주소',
  phone: '전화번호',
  'resident-id': '주민등록번호',
  'student-id': '학번',
  copyright: '저작권 표시',
  'third-party-figure': '출처가 따로 있는 그림·표',
  photo: '사람 사진',
  personal: '그 밖의 개인정보',
  other: '기타',
};

const rules = [
  { kind: 'email', pattern: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/, reason: '연락처가 공개됩니다.' },
  { kind: 'phone', pattern: /(?<!\d)(?:\+82[-\s]?)?0\d{1,2}[-.\s)]\s?\d{3,4}[-.\s]\d{4}(?!\d)/, reason: '연락처가 공개됩니다.' },
  { kind: 'resident-id', pattern: /(?<!\d)\d{6}[-\s]?[1-4]\d{6}(?!\d)/, reason: '주민등록번호 형식입니다.' },
  { kind: 'student-id', pattern: /학번\s*[:：]?\s*\d{8,10}/, reason: '학번이 공개됩니다.' },
  { kind: 'copyright', pattern: /©|\(c\)\s*\d{4}|copyright|all rights reserved|무단\s*전재|저작권/i, reason: '저작권 표시가 있는 자료입니다. 공개 가능 여부를 확인해야 합니다.' },
  { kind: 'third-party-figure', pattern: /^(?:출처|자료|source|reprinted|adapted|from)\s*[:：]|(?:reprinted|adapted) (?:from|with permission)/i, reason: '다른 자료에서 가져온 그림·표일 수 있습니다.' },
];

const defaultAction = { email: 'mask', phone: 'mask', 'resident-id': 'mask', 'student-id': 'mask', copyright: 'replace-page', 'third-party-figure': 'replace-page' };

// pages: [{ n, lines: [{ text, box }] }] from readPdfPages.
export function scanPages(pages) {
  const proposals = [];
  for (const { n, lines } of pages) {
    for (const line of lines) {
      for (const rule of rules) {
        // One proposal per rule and line: a line with two copyright marks needs one decision.
        const match = rule.pattern.exec(line.text);
        if (match) {
          proposals.push({
            page: n,
            kind: rule.kind,
            text: match[0].trim(),
            box: line.box,
            action: defaultAction[rule.kind],
            reason: rule.reason,
            source: 'scan',
            decision: 'pending',
          });
        }
      }
    }
  }
  return numberProposals(proposals);
}

export function numberProposals(proposals) {
  return proposals.map((proposal, index) => ({ id: `r${String(index + 1).padStart(3, '0')}`, ...proposal }));
}

export function validateReview(review, totalPages) {
  const errors = [];
  if (!review || !Array.isArray(review.proposals)) return ['review.json에 proposals 목록이 없습니다.'];
  const ids = new Set();
  for (const proposal of review.proposals) {
    const where = proposal.id || '(id 없음)';
    if (!proposal.id || ids.has(proposal.id)) errors.push(`${where}: id가 없거나 겹칩니다.`);
    ids.add(proposal.id);
    if (!Number.isInteger(proposal.page) || proposal.page < 1 || proposal.page > totalPages) errors.push(`${where}: 쪽 번호가 범위를 벗어납니다.`);
    if (!kinds[proposal.kind]) errors.push(`${where}: 알 수 없는 종류 ${proposal.kind}`);
    if (!actions[proposal.action]) errors.push(`${where}: 알 수 없는 처리 ${proposal.action}`);
    if (proposal.action === 'mask') {
      const box = proposal.box;
      if (!Array.isArray(box) || box.length !== 4 || box.some(value => typeof value !== 'number' || value < 0 || value > 1)) {
        errors.push(`${where}: 가릴 영역(box)이 없거나 잘못되었습니다.`);
      }
    }
    if (!['pending', 'approve', 'reject'].includes(proposal.decision)) errors.push(`${where}: 결정은 pending, approve, reject 중 하나여야 합니다.`);
    if (!proposal.reason) errors.push(`${where}: 제안 이유가 없습니다.`);
  }
  return errors;
}

// What an approved review does to each page.
export function pagePlan(review, totalPages) {
  const approved = review.proposals.filter(proposal => proposal.decision === 'approve');
  const plan = new Map();
  for (let n = 1; n <= totalPages; n++) plan.set(n, { exclude: false, replace: false, masks: [] });
  for (const proposal of approved) {
    const page = plan.get(proposal.page);
    if (proposal.action === 'exclude-page') page.exclude = true;
    if (proposal.action === 'replace-page') page.replace = true;
    if (proposal.action === 'mask') page.masks.push(proposal.box);
  }
  return plan;
}

export function reviewSummary(review) {
  const rows = review.proposals.map(proposal => {
    const decision = { approve: '승인', reject: '반려', pending: '미결정' }[proposal.decision];
    const text = proposal.source === 'scan' && ['email', 'phone', 'resident-id', 'student-id'].includes(proposal.kind)
      ? '(개인정보, 내용 생략)'
      : (proposal.text || '').replace(/\|/g, '\\|').slice(0, 60);
    const source = proposal.source === 'claude' ? 'Claude' : '자동 검사';
    return `| ${proposal.id} | ${proposal.page} | ${kinds[proposal.kind] ?? proposal.kind} | ${text} | ${actions[proposal.action] ?? proposal.action} | ${source} | ${decision} |`;
  });
  return ['| ID | 쪽 | 종류 | 내용 | 처리 | 제안 | 결정 |', '| --- | --- | --- | --- | --- | --- | --- |', ...rows].join('\n');
}
