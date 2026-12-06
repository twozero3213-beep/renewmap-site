/* 선택한 카드와 화면용 행을 그대로 쓴다. 파일을 받을 때 지표를 재계산하지 않는다. */
"use strict";
(function (root, build) {
  if (typeof module === "object" && module.exports) module.exports = build;
  else root.departmentWorkbook = build;
})(globalThis, function departmentWorkbook(XLSX, { department, area, card, filter, rows, href, partial }) {
  const { utils } = XLSX;
  const book = utils.book_new();
  function sheet(name, values, widths) {
    const result = utils.aoa_to_sheet(values);
    result["!cols"] = widths.map((wch) => ({ wch }));
    utils.book_append_sheet(book, result, name);
    return result;
  }
  // Excel 기본 인쇄에서 셀 안 줄바꿈이 가려지므로 한글이 들어갈 실제 행으로 나눈다.
  const ruleLines = [];
  const lineLimit = 26;
  for (const line of (card.rule ?? "").split(/\r\n?|\n/)) {
    const characters = Array.from(line);
    while (characters.length > lineLimit) {
      const lastSpace = characters.slice(0, lineLimit).findLastIndex((character) => /\s/u.test(character));
      const count = lastSpace < 0 ? lineLimit : lastSpace + 1;
      ruleLines.push(characters.splice(0, count).join(""));
    }
    ruleLines.push(characters.join(""));
  }
  const publicLabel = "같은 조건의 공개 화면";
  const summary = sheet("검토 근거", [
    ["항목", "내용"], ["지역", area], ["부서 보기", department], ["지표", card.label],
    ["지표 카드 전체 값", card.value], ["자료 기준", card.basis],
    ...ruleLines.map((line, i) => [i === 0 ? "계산 기준과 자료의 한계" : "", line]),
    ["상세 목록 조건", filter?.label || "카드 기본 보기"], ["상세 목록 행 수", rows.length],
    ["자료 상태", partial ? "부서 화면의 일부 자료를 불러오지 못했습니다. 다시 확인해 주세요." : "공개 화면에서 불러온 자료"],
    [publicLabel, { t: "s", v: "공개 화면 열기", l: { Target: href } }],
  ], [24, 52]);
  summary["!margins"] = { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
  const links = new Map();
  function addLink(entry, place) {
    if (!entry?.href) return;
    let url;
    try { url = new URL(entry.href, href); } catch { return; }
    if (!["http:", "https:"].includes(url.protocol)) return;
    const key = entry.label + "\n" + url.href;
    if (!links.has(key)) links.set(key, [place, entry.label, url.href]);
    return url.href;
  }
  for (const entry of card.sources || []) addLink(entry, "지표 출처");
  for (const entry of card.links || []) addLink(entry, "카드의 원문·관련 화면");
  const headers = card.headers || ["상세 항목"];
  const detail = sheet("상세 목록", [headers, ...rows.map((row) => row.map((value) => value?.label ?? value))],
    headers.map((_, index) => index === 0 ? 32 : 38));
  if (rows.length) detail["!autofilter"] = { ref: detail["!ref"] };
  rows.forEach((row, r) => row.forEach((entry, c) => {
    const url = addLink(entry, headers[c]);
    if (url) detail[utils.encode_cell({ r: r + 1, c })].l = { Target: url };
  }));
  addLink({ label: publicLabel, href }, "검토 근거");
  const sources = sheet("출처와 연결", [["표시 위치", "화면에 표시한 이름", "주소"], ...links.values()], [27, 55, 95]);
  let n = 2;
  for (const [, , url] of links.values()) sources["C" + n++].l = { Target: url };
  return book;
});
