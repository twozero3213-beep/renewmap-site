(function () {
  'use strict';
  const search = document.getElementById('ruleSearch');
  const input = document.getElementById('ruleQuery');
  const status = document.getElementById('ruleCount');
  const reset = document.getElementById('ruleReset');
  const normalize = value => value.normalize('NFKC').toLowerCase();
  const rows = Array.from(document.querySelectorAll('#ruleRegister tr[data-rule]'), row => ({
    row, text: normalize(Array.from(row.cells).slice(0, 2).map(cell => cell.innerText).join(' '))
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
