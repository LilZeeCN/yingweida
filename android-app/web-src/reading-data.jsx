/* CET-6 Reading Comprehension Bank (2023.12 - 2026.06, 18 Sets x 30 Qs = 540 Real Questions) */
/* Auto-generated from Desktop CET-6 真题 & 解析 PDFs. Excludes Writing & Translation per user scope. */

window.CET6_READING_PAPERS = (function loadCet6ReadingPapers() {
  let papers = [];
  try {
    if (Array.isArray(window.BETA_READING_PAPERS)) {
      papers = window.BETA_READING_PAPERS;
    } else {
      const request = new XMLHttpRequest();
      request.open('GET', 'assets/reading-papers.json', false);
      request.send(null);
      if (request.status === 200) {
        const parsed = JSON.parse(request.responseText);
        if (Array.isArray(parsed)) papers = parsed;
      }
    }
  } catch (error) { if (window.console) console.error("阅读题库加载失败: assets/reading-papers.json"); }
  // 卷面指令（Directions / Answer Sheet / 答题说明）在抓取时被混进了标题与正文，装载时统一净化一次，
  // 下游所有消费方拿到的就是干净数据。段落只隐藏不删除，保证批注偏移与题号定位不变。
  return window.ReadingTextHygiene ? window.ReadingTextHygiene.sanitizePapers(papers) : papers;
})();

window.CET6_READING_INDEX = {};
window.CET6_READING_PAPERS.forEach((p) => {
  window.CET6_READING_INDEX[p.id] = p;
});

window.findReadingPaperAndSection = function findReadingPaperAndSection(paperId, sectionId) {
  const paper = window.CET6_READING_INDEX[paperId] || window.CET6_READING_PAPERS[0];
  if (!paper) return { paper: null, section: null };
  const section = paper.sections.find((s) => s.id === sectionId) || paper.sections[0];
  return { paper, section };
};
