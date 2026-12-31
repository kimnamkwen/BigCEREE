# 보건의료 빅데이터 및 비교효과연구 경제성평가 센터

이 프로젝트는 센터 및 연구실 소개, 임상연구, 빅데이터 분석, 경제성 평가, 프로젝트, 강의 정보 제공을 위한 웹 포털입니다.

## 주요 화면 기능

-   센터 및 연구진 소개
-   임상연구·빅데이터 분석·경제성평가 기본 이론 안내
-   진행중/완료 프로젝트 및 강의 일정 안내
-   논문, 보고서, 템플릿 등 다운로드 연동

## 발표논문

-   **센터 소개 → 발표논문**에서는 `publications-data.js` 목록에서 2010년 이후(2010년 포함)에 발행된 논문을 제목·저자·학술지와 발행연도로 검색할 수 있습니다. 목록을 확인할 때는 [부산대 연구실적](https://scholar2.pusan.ac.kr/resources?f%5Bscholar%5D=01a19069-b4f5-7458-878c-da00023bec69&sort=year)과 KCI·PubMed의 개별 논문 정보를 대조합니다.
-   확인한 논문의 제목, 저자, 학술지, 연도와 DOI·PMID·KCI 상세 링크·공식 URL 중 하나를 `publications-data.js`에 추가합니다.

### 발표논문 후보 수집

`Publication catalog`는 기본 브랜치에 반영된 뒤 매주 화요일 오전 10시 17분(한국 시간)에 후보를 수집합니다. 즉시 조회하려면 **Actions → Publication catalog → Run workflow**에서 `main`을 선택합니다. 결과 요약은 Actions 실행 화면에 표시되며, 상세 보고서는 **Artifacts → publication-candidates**에서 받을 수 있습니다.

```sh
npm ci --prefix scripts --ignore-scripts --no-audit --no-fund
node scripts/publications.mjs check
node scripts/publications.mjs collect > publication-candidates.json
```

후보 보고서에는 2010년부터 발행된 논문의 신규 후보, 서지 변경, 추가 검토가 필요한 항목이 들어갑니다. DOI·PMID·KCI ID가 일치하는 레코드를 대조하고, 식별자가 충돌하거나 제목만 일치하는 경우는 검토 대상으로 표시합니다. 한 출처의 조회가 실패하면 다른 출처 결과와 실패 사유를 보존합니다. 게시할 내용은 검토 후 `publications-data.js`에 반영하고 PR로 제출합니다.

#### Google Drive로 누락 논문 제출

교수님은 전용 비공개 폴더에 PDF를 올립니다. 수집 작업은 PDF 첫 페이지와 문서 메타데이터에서 DOI를 찾고 Crossref 제목과 대조합니다. Crossref에서 논문을 확인할 수 없는 경우, PDF의 제목·저자·연도·권·호·쪽수가 기존 KCI 논문과 모두 일치하면 이미 게시된 논문으로 처리합니다. 신규 서지가 확인되면 기존 PubMed·Crossref 결과와 함께 후보로 검토할 수 있습니다. 스캔본, DOI가 없는 PDF, 25 MiB를 넘는 PDF와 서지가 불확실한 PDF는 확인이 필요한 사유를 표시합니다. 보고서에는 공개 서지정보와 파일 참조 코드가 들어갑니다. PDF와 파일명, Drive 링크는 전용 폴더에서 관리합니다.

운영 환경을 연결하려면 다음을 설정합니다.

1. 센터가 관리하는 Google Cloud 프로젝트에서 Drive API를 활성화합니다. 수집 전용 서비스 계정을 만들고 운영용 Drive 폴더에 **뷰어**로 공유합니다.
2. GitHub OIDC를 Google Cloud Workload Identity Federation에 연결합니다. 신뢰 조건은 이 저장소의 `main` 브랜치에서 실행되는 `.github/workflows/publications.yml`로 제한하고, 서비스 계정에 해당 연동 주체의 `roles/iam.workloadIdentityUser`를 부여합니다. [GitHub와 Google Cloud OIDC 연결](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-google-cloud-platform)
3. **Settings → Secrets and variables → Actions**에서 `PUBLICATIONS_DRIVE_FOLDER_ID`는 **Secrets**에, `PUBLICATIONS_DRIVE_WORKLOAD_IDENTITY_PROVIDER`(제공자 전체 리소스 이름)와 `PUBLICATIONS_DRIVE_SERVICE_ACCOUNT`(서비스 계정 이메일)는 **Variables**에 등록합니다. Drive 연결 전에는 PubMed와 Crossref 수집부터 사용할 수 있습니다.

테스트용 폴더는 로컬 시험에서만 사용합니다. 로컬 수집 실행에는 `PUBLICATIONS_DRIVE_FOLDER_ID`와 Drive 읽기 권한이 있는 단기 토큰을 `PUBLICATIONS_DRIVE_ACCESS_TOKEN`으로 전달합니다. 확인이 필요한 PDF를 보고서의 `fileRef`와 대조할 때는 PDF 파일 ID의 SHA-256 해시 앞 16자리를 사용합니다.

## 수업 페이지 데이터

`content/lessons/<과목>/<주차>.json`은 수업 페이지(`classes/<과목>/<주차>/present/index.html`)를 데이터로 정리한 파일입니다. 목차, 슬라이드 범위, R 실습 코드를 따로 다룰 수 있어 이후 자료 변환과 R 실습 템플릿에 씁니다.

```sh
node scripts/lessons.mjs import   # 수업 페이지에서 데이터 파일을 다시 만듭니다
node scripts/lessons.mjs build    # 데이터 파일에서 수업 페이지를 만듭니다
node scripts/lessons.mjs check    # 데이터 파일과 수업 페이지가 같은지 확인합니다
node --test scripts/lessons.test.mjs
```

- 공통 부분(머리, 상단 도구, 슬라이드 보기, webR 실행)은 `scripts/lessons/templates/`에 있습니다.
- 공통 형식과 다른 부분은 데이터 파일의 `raw`에 원래 글 그대로 둡니다. 그래서 지금의 27개 페이지가 한 글자도 바뀌지 않고 다시 만들어집니다.
- 당분간 수업 페이지 HTML을 고치는 방식은 그대로입니다. HTML을 고친 뒤 `import`로 데이터 파일을 맞춥니다. 템플릿으로 넣은 R 실습은 코드가 템플릿과 같으면 `import` 뒤에도 템플릿 선택이 유지됩니다.

## 수업 자료 변환 (Drive → 수업 페이지)

Drive의 `수업자료/<학기>/<과목>/<주차>/` 폴더에 강의 PDF 한 개와 R·CSV 파일을 올리면, 자체 변환기(`convert`)가 언어 모델 없이 수업 페이지 초안을 만듭니다. 사람이 관리 화면에서 고치고 삭제 제안을 결정한 뒤 `apply`로 PR을 엽니다. 변환기 설계는 `docs/specs/converter.md`에 있습니다. `.claude/skills/class-materials/SKILL.md`의 Claude Code 순서는 변환기가 다 갖춰질 때까지 쓰는 임시 방법입니다.

```sh
npm ci --prefix scripts --ignore-scripts --no-audit --no-fund
node scripts/class-materials.mjs sync 2026-1/economic-evaluation/14      # Drive에서 받기(.materials/, 커밋하지 않음)
node scripts/class-materials.mjs prepare 2026-1/economic-evaluation/14   # 쪽 이미지·글자·삭제 제안·빈 초안
node scripts/class-materials.mjs convert 2026-1/economic-evaluation/14   # PDF에서 수업 초안(draft.json)과 변환 보고서
node scripts/class-materials.mjs semester 2026-1 economic-evaluation/14  # 학기 없이 만든 주차에 학기 붙이기(--all: 학기 없는 주차 전부)
node scripts/class-materials.mjs recommend 2026-1/economic-evaluation/14 # 추천 R 실습
node scripts/class-materials.mjs status 2026-1/economic-evaluation/14    # Drive 폴더 경고와 반영 전 검사
node scripts/class-materials.mjs apply 2026-1/economic-evaluation/14     # 공개용 파일과 수업 페이지 생성
node scripts/class-materials.mjs convert --evaluate                      # 저장소의 26주차로 변환기 평가
node --test scripts/class-materials.test.mjs scripts/converter.test.mjs
```

- **폴더 이름:** 학기 폴더는 `2026-1`, `2026-1학기`, `2026년 1학기` 모두 `2026-1`로 읽습니다. 과목 폴더는 `economic-evaluation`처럼 수업 주소이거나 `경제성평가`처럼 `content/courses.json`의 과목 이름입니다. 주차 폴더는 `14` 또는 새 주차라면 `14-reporting`처럼 페이지 주소를 붙이고, 그 안에 PDF 한 개와 R·CSV 파일을 하위 폴더 없이 둡니다. 학기 폴더 없이 `수업자료/<과목>/<주차>/`로 둔 예전 폴더도 읽으며, 이때는 `economic-evaluation/14`처럼 적습니다.
- **폴더 경고:** 규칙에 맞지 않는 학기·과목·주차 폴더, 주차 폴더 안의 하위 폴더, PDF가 없거나 둘 이상인 주차, PDF·R·CSV가 아닌 파일, 같은 주차를 가리키는 폴더 두 개는 받지 않고 경고로 알립니다. `sync`가 경고를 출력하고 `.materials/sync-warnings.json`에 남기며, `status`가 그 주차와 관련된 경고를 다시 보여 줍니다. 경고가 있어도 나머지는 받습니다.
- **Drive 연결:** 발표논문 수집(PR 3)과 같은 방식으로 읽기 전용 서비스 계정을 씁니다. 로컬 실행에는 `CLASS_MATERIALS_DRIVE_FOLDER_ID`와 단기 토큰 `CLASS_MATERIALS_DRIVE_ACCESS_TOKEN`이 필요합니다.
- **변환기:** PDF의 글 위치·글자 크기로 머리글·바닥글을 지우고, 쪽 종류(표지·목차·본문·끝)를 가르고, 목차 쪽·번호 붙은 제목·구분 쪽으로 절을 나눕니다. 글머리 수준, 표, R 코드, 수식 줄을 옮기고 절마다 근거 쪽을 남깁니다. 원본 글만 옮기며 요약·해설은 쓰지 않습니다(`kb.mode: verbatim`). 이미 고친 `draft.json`은 덮어쓰지 않고 새 초안을 `draft.next.json`에 둡니다. 글자 정보가 없는 쪽은 OCR(RapidOCR) 단계가 붙을 때까지 `convert-report.json`의 '먼저 볼 곳'에 올립니다.
- **학기 매칭:** 학기를 모를 때는 `economic-evaluation/14`처럼 학기 없이 받아 변환하고, 학기가 정해지면 `semester`로 따로 붙입니다. 작업 폴더를 `.materials/<학기>/<과목>/<주차>/`로 옮기고 `manifest.json`과 초안의 출처(`kb.sources`)에 학기를 적습니다. 다른 학기로 옮길 수도 있고, 옮길 자리에 이미 폴더가 있으면 멈춥니다. `status`는 학기가 없는 주차에 안내를 띄웁니다.
- **변환기 평가:** `convert --evaluate`가 저장소의 공개 PDF 26개를 변환해 사람이 만든 수업 데이터와 비교합니다. 2026-12-29 기준 절 경계 85/101(84%), 근거 쪽 60/63(95%), 26주차 모두 형식 검사 통과입니다.
- **삭제 제안(D6):** 자동 검사가 이메일·전화번호·주민등록번호·학번·저작권 표시·출처 표기를 찾고, 관리자가 사진·교재 그림 등을 더합니다. 관리자가 제안마다 승인 또는 반려하기 전에는 반영되지 않습니다. 승인한 제안은 영역 가림, 쪽 비공개, 빈 화면 대체로 처리합니다.
- **공개용 PDF:** 공개하는 쪽 이미지로 다시 만듭니다. 가린 글자가 PDF 글자 정보에 남지 않습니다.
- **반영 범위(D4):** 결과는 PR까지입니다. 이미 있는 주차는 `--replace`를 붙여야 덮어씁니다. 수업 열기는 계속 `classes/access.json`에서 합니다.

### R 실습 템플릿

`content/r-templates/<id>.json`에 템플릿을 둡니다. 경제성평가(`econ-`) 20개, 보건의료통계학(`bios-`) 23개는 각 주차의 R 실습을 바탕으로 만들었고, 일반 템플릿 8개가 더 있습니다.

| 필드 | 뜻 |
| --- | --- |
| `params` | 코드의 `{{이름}}` 자리에 넣을 값과 기본값 |
| `lessons` | 이 템플릿을 만든 주차(`과목/주차`). 그 주차에서 먼저 추천합니다 |
| `keywords` | 수업 내용과 맞으면 추천합니다 |
| `courses` | 쓸 수 있는 과목. 보건의료통계학 템플릿은 `vas.csv`를 읽습니다 |
| `pkgs` | 실습 칸이 먼저 설치할 R 패키지 |
| `example.expect` | 기본값으로 실행했을 때 출력에 나와야 하는 글자. 아래 명령으로 webR에서 확인합니다 |

수업 데이터에서는 다음처럼 씁니다.

```json
{ "t": "r", "label": "R · 실습 1. ICER와 순편익", "template": "icer-nmb", "values": { "wtp": "25000000" } }
```

기대 출력 검사는 webR(약 160MB)을 따로 설치해서 돌립니다. 51개에 1분 남짓 걸립니다. PR에서는 `Lessons` 작업의 `r-templates`가 같은 검사를 합니다.

```powershell
npm install --prefix scripts --no-save --ignore-scripts webr@0.6.1
node scripts/lessons/check-r-templates.mjs            # 전체
node scripts/lessons/check-r-templates.mjs icer-nmb   # 일부
```

### 관리 화면 (시연)

`admin/lessons/`는 기능만 있는 시연 화면입니다(D5). 수업을 골라 R 실습을 템플릿으로 바꾸거나 추가하고, 추천 실습을 보고, `review.json`의 삭제 제안을 결정할 수 있습니다. 저장은 하지 않고 고친 파일을 내려받습니다. 실제 운영에서는 `content/lessons/`의 파일을 GitHub에서 고쳐 PR로 올립니다.

## 수업 자료집 (`/kb/`)과 실습 (`/practice/`)

강의 PDF를 장·절로 정리한 읽기용 자료집입니다. 장마다 그 주차의 R 실습을 붙였고, 브라우저 안의 R(webR 0.6.1)로 실행하고 예시 결과와 비교할 수 있습니다. 입장은 수업 페이지와 같은 `classes/access.json`을 따르며 `?preview=1`이면 모두 열립니다. 기존 수업 페이지와 발표 화면은 바뀌지 않습니다.

```powershell
node scripts/kb.mjs convert                       # 공개 PDF → content/kb/<과목>/<장>.json (변환기, 고친 장은 건너뜀)
node scripts/kb.mjs practices                     # 수업 페이지의 R 칸 → content/practices/<과목>/<id>.json
node scripts/kb/check-practices.mjs --write       # webR로 실행해 확인 조건과 예시 결과를 씀(5분 남짓)
node scripts/kb.mjs build                         # kb/, practice/, api/v1/ 생성
node scripts/kb.mjs check                         # 데이터 검사, 생성 파일 일치
node scripts/kb/check-practices.mjs               # 모든 실습이 확인 조건을 통과하는지
node --test scripts/kb.test.mjs
```

- **장 데이터:** 절마다 제목·소제목·목록·표·코드·수식·그림 블록이 있고, 블록마다 원본 쪽 번호가 붙습니다. 슬라이드마다 반복되는 제목은 한 번만 씁니다. 슬라이드는 통째로 보여 주지 않고, 슬라이드에 그려진 그림만 잘라 그 쪽 글 다음에 둡니다(`kb/figures/`). 원본 쪽 링크는 검토용이라 `status: draft`인 장에만 보입니다. 원본 글만 옮깁니다(`mode: verbatim`).
- **고친 장:** 변환 때 기록한 `generated.digest`와 절 내용이 다르면 고친 장으로 보고 `convert`가 덮어쓰지 않습니다. `--force`로만 바꿉니다.
- **실습:** 수업 페이지의 R 코드를 그대로 옮기고, 수업의 준비 코드·자료(`_env/`)를 같이 둡니다. 앞 실습이 필요한 실습은 `requires`로 먼저 실행합니다. 확인 조건은 두 번 실행해 같게 나온 출력 줄만 씁니다.
- **수식:** 수식 블록의 `tex`(LaTeX), 문장이나 목록 항목의 `math`(`[{ text, tex }]`, 글 속 수식 자리와 LaTeX)를 빌드 때 KaTeX로 조판합니다. 나눗셈은 `\frac`으로 쓰고(첨자와 이름 속 슬래시는 그대로), 줄 속 분수도 제 크기로 보여 줍니다. `scripts/kb/tex.mjs`의 `slashToFrac`이 슬래시 나눗셈을 분수로 바꾸고, 테스트가 남은 슬래시 나눗셈이 없는지 확인합니다. 원문 글은 그대로 두고 LaTeX만 덧붙입니다. 슬라이드에 이미지로만 있는 수식은 `{ "t": "formula", "text": "", "tex": …, "from": "image" }`로 둡니다. `check`가 모든 LaTeX를 KaTeX로 읽어 봅니다. KaTeX 파일은 `kb/assets/katex/`에 함께 둡니다.
- **API:** `api/v1/`의 JSON은 `docs/specs/api/openapi.yaml`의 1단계 주소와 같습니다. 용어집(`concepts.json`)은 아직 없습니다.

## 링크 및 참고

-   **교수 상세 프로필:**\
    [<https://drkim.pusan.ac.kr/drkim/index.do>]

    -   메뉴에서 "교수소개" 클릭 시, 화면에 "교수 상세 프로필" 을 확인할 수 있습니다.

-   **의한협진모니터링센터:**\
    [<https://www.mcmc.re.kr/>]

-   **GitHub:**\
    [<https://github.com/kimnamkwen/BigCEREE>]
