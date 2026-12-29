const tinnitusCostPaper = catalogResearchPaper('kciUrl', 'https://www.kci.go.kr/kciportal/ci/sereArticleSearch/ciSereArtiView.kci?sereArticleSearchBean.artiId=ART001438887');

const economicResearchSections = [
  {
    key: 'trial-based-evaluation',
    label: '임상연구 병행 경제성평가',
    theory: '임상연구에서 수집한 비용과 건강 결과를 이용해 치료군과 비교군을 평가합니다. 비용효용분석은 두 군의 비용 차이를 질보정수명(QALY) 차이로 나누어 건강 개선 한 단위에 드는 추가 비용을 추정합니다.',
    caseStudy: {
      title: '요추 수술 후 통증 환자의 전침 병행 치료',
      question: '통상 치료에 전침을 추가하면 통상 치료만 받는 경우와 비교해 비용과 건강 결과가 어떻게 달라질까요?',
      method: '두 치료군을 무작위로 배정한 임상시험에서 24주 동안 삶의 질과 의료비, 비의료비, 생산성 손실을 조사했습니다.',
      result: '사회적 관점에서 전침을 추가했을 때 질보정수명 1년을 더 얻는 데 드는 비용은 약 705만 원으로 추정됐습니다.',
      interpretation: '해당 시험에 참여한 환자와 24주 추적 자료를 바탕으로 산출한 결과입니다.',
      paper: catalogResearchPaper('doi', '10.3390/su12125033'),
      summary: 'research/electroacupuncture-cua-2020/index.html',
    },
    references: [
      {
        paper: catalogResearchPaper('pmid', '29368636'),
        note: '요추 수술 후 전침 치료 임상시험의 비용과 삶의 질 수집 계획을 설명합니다.',
      },
      {
        paper: catalogResearchPaper('pmid', '33341226'),
        note: '같은 임상시험에서 통증과 신체 기능의 변화를 비교했습니다.',
      },
      {
        paper: catalogResearchPaper('doi', '10.1186/s12906-025-04910-1'),
        note: '안면마비 환자의 의·한 협진과 통상 치료에서 비용과 건강 결과를 비교했습니다.',
      },
    ],
  },
  {
    key: 'model-based-evaluation',
    label: '모델링 경제성평가',
    theory: '임상시험, 문헌, 통계자료를 모형에 결합해 치료별 비용과 건강 결과를 추정합니다. 의사결정나무는 가능한 치료 경로를 비교하고, 마르코프 모형은 시간에 따라 건강 상태가 바뀌는 과정을 추정합니다.',
    caseStudy: {
      title: '무릎 골관절염 환자의 침 치료 병행',
      question: '경증·중등도 무릎 골관절염이 있는 국내 여성 환자에게 침 치료를 추가하면 10년간 비용과 건강 결과는 어떻게 달라질까요?',
      method: '통상 치료와 침 병행 치료를 6개월 주기의 마르코프 모형으로 비교했습니다.',
      result: '침 병행군의 비용과 질보정수명이 모두 높게 추정됐으며, 연구에서 적용한 기준에서는 비용효과적인 것으로 평가됐습니다.',
      interpretation: '대상 환자군, 치료 효과와 비용 등 모형에 입력한 가정에 따른 추정입니다.',
      paper: catalogResearchPaper('pmid', '37664453'),
      summary: 'research/knee-oa-acupuncture-markov-2023/index.html',
    },
    references: [
      {
        paper: tinnitusCostPaper,
        note: '의사결정나무로 만성 이명의 두 한약 치료에 대한 10주간 비용과 질보정수명을 비교했습니다.',
      },
      {
        paper: catalogResearchPaper('pmid', '21106108'),
        note: '마르코프 모형으로 만성 요통의 통상 치료와 침 병행 치료를 5년 동안 비교했습니다.',
      },
    ],
  },
  {
    key: 'budget-impact-analysis',
    label: '재정추계분석',
    theory: '건강보험 같은 지불자가 새 치료를 급여에 포함할 때 연도별 지출이 얼마나 달라지는지 추정합니다. 대상 환자 수, 이용률, 수가와 기존 치료 이용의 변화를 반영해 현행과 급여 도입 시나리오의 예산을 비교합니다.',
    references: [
      {
        paper: tinnitusCostPaper,
        note: '만성 이명의 두 한약 치료에 드는 10주간 환자당 비용을 사회적 관점에서 추정했습니다.',
      },
      {
        paper: {
          title: '의·한 협진 2단계 시범사업 평가 연구',
          authors: '윤강재, 이아영, 김한성, 최지희, 이정아, 김남권, 황도경, 이상영',
          journal: '건강보험심사평가원',
          year: 2019,
          url: 'https://repository.hira.or.kr/handle/2019.oak/724',
        },
        note: '건강보험 청구자료를 바탕으로 시범사업의 의료 이용량과 진료비를 분석했습니다.',
      },
      {
        paper: catalogResearchPaper('doi', '10.7231/jon.2019.30.1.031'),
        note: '건강보험 청구자료에서 관찰된 치매와 경도인지장애 진료비를 분석했습니다.',
      },
    ],
  },
].map(({ key, label, theory, caseStudy, references }) => ({
  key,
  permalink: key,
  label,
  content: `
    <h3>${label}</h3>
    <p>${theory}</p>
    ${caseStudy ? `<section class="research-case">
      <h4>${caseStudy.title}</h4>
      <dl class="research-case-details">
        <div><dt>연구 질문</dt><dd>${caseStudy.question}</dd></div>
        <div><dt>연구 방법</dt><dd>${caseStudy.method}</dd></div>
        <div><dt>핵심 결과</dt><dd>${caseStudy.result}</dd></div>
        <div><dt>해석 범위</dt><dd>${caseStudy.interpretation}</dd></div>
      </dl>
      ${researchReference(caseStudy.paper)}
      ${caseStudy.summary ? `<p class="research-summary-link"><a href="${caseStudy.summary}">연구 소개 자세히 보기</a></p>` : ''}
    </section>` : ''}
    <section class="related-research">
      <h4>참고 자료</h4>
      <ul class="research-references" role="list">
        ${references.filter(({ paper }) => paper).map(({ paper, note }) => `
          <li>
            ${researchReference(paper)}
            <p>${note}</p>
          </li>
        `).join('')}
      </ul>
    </section>
  `,
}));

function catalogResearchPaper(field, value) {
  return (typeof publicationCatalog === 'undefined' ? [] : publicationCatalog).find(paper => paper[field] === value);
}

function researchReference(paper) {
  if (!paper) return '';
  const reference = publicationElement('div', 'research-reference');
  const link = publicationElement('a', '', paper.title);
  link.href = publicationUrl(paper);
  reference.append(link, publicationElement('div', 'publication-authors', `${paper.authors} (${paper.year}), ${paper.journal}`));
  return reference.outerHTML;
}
