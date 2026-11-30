(function () {
  'use strict';
  const search = document.getElementById('ruleSearch');
  const input = document.getElementById('ruleQuery');
  const status = document.getElementById('ruleCount');
  const reset = document.getElementById('ruleReset');
  const normalize = value => value.normalize('NFKC').toLowerCase();
  // textContent: 이 표는 접힌 칸(details) 안에 있을 수 있고, 접힌 동안 innerText는 빈 글자라 검색이 0건이 됐다(2026-11-30)
  const rows = Array.from(document.querySelectorAll('#ruleRegister tr[data-rule]'), row => ({
    row, text: normalize(Array.from(row.cells).slice(0, 2).map(cell => cell.textContent).join(' ')).replace(/\s+/g, ' ')
  }));
  function filter() {
    const words = normalize(input.value).trim().split(/\s+/).filter(Boolean);
    let count = 0;
    for (const { row, text } of rows) {
      row.hidden = !words.every(word => text.includes(word));
      if (!row.hidden) count++;
    }
    status.textContent = count ? '등록 기준 ' + rows.length + '개 중 ' + count + '개를 표시합니다.' : '찾은 기준이 없습니다. 이름이나 버전을 확인하거나 전체 보기를 누르세요.';
  }
  input.addEventListener('input', filter);
  reset.addEventListener('click', () => {
    input.value = '';
    filter();
    input.focus();
  });
  function revealLinkedRow() {
    const id = location.hash.slice(1);
    const entry = rows.find(({ row }) => row.id === id);
    if (!entry?.row.hidden) return;
    input.value = '';
    filter();
    entry.row.scrollIntoView({ block: 'start' });
  }
  window.addEventListener('hashchange', revealLinkedRow);
  filter();
  revealLinkedRow();
  search.hidden = false;
})();
