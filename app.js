const elements = {
  form: document.querySelector("#search-form"),
  input: document.querySelector("#search-input"),
  clearButton: document.querySelector("#clear-button"),
  stage: document.querySelector("#search-stage"),
  modeButtons: document.querySelectorAll(".mode-button"),
  privateImport: document.querySelector("#private-import"),
  privateFiles: document.querySelector("#private-files"),
  privateFileStatus: document.querySelector("#private-file-status"),
  monitorHome: document.querySelector("#monitor-home"),
  monitorHomeList: document.querySelector("#monitor-home-list"),
  searchDisclosure: document.querySelector("#search-disclosure"),
  resultsView: document.querySelector("#results-view"),
  resultsTitle: document.querySelector("#results-title"),
  resultsCount: document.querySelector("#results-count"),
  databaseStatus: document.querySelector("#database-status"),
  sourceBar: document.querySelector("#source-bar"),
  sourceFilters: document.querySelector("#source-bar .source-filters"),
  researchPaths: document.querySelector("#research-paths"),
  advancedPanel: document.querySelector("#advanced-panel"),
  dateFrom: document.querySelector("#date-from"),
  dateTo: document.querySelector("#date-to"),
  authorityFilter: document.querySelector("#authority-filter"),
  exactFilter: document.querySelector("#exact-filter"),
  databasePanel: document.querySelector("#database-panel"),
  databaseDock: document.querySelector("#database-dock"),
  loadingState: document.querySelector("#loading-state"),
  errorState: document.querySelector("#error-state"),
  resultsLayout: document.querySelector("#results-layout"),
  resultsList: document.querySelector("#results-list"),
  memoContent: document.querySelector("#memo-content"),
  visualGrid: document.querySelector("#visual-grid"),
  visualsTab: document.querySelector("#visuals-tab"),
  sort: document.querySelector("#result-sort"),
  exportButton: document.querySelector("#export-button"),
  saveQueryButton: document.querySelector("#save-query-button"),
  monitorQueryButton: document.querySelector("#monitor-query-button"),
  workspaceButton: document.querySelector("#workspace-button"),
  workspaceCount: document.querySelector("#workspace-count"),
  printButton: document.querySelector("#print-button"),
  copySummaryButton: document.querySelector("#copy-summary-button"),
  retryButton: document.querySelector("#retry-button"),
  workspaceDialog: document.querySelector("#workspace-dialog"),
  workspaceClose: document.querySelector("#workspace-close"),
  savedQueryList: document.querySelector("#saved-query-list"),
  monitorList: document.querySelector("#monitor-list"),
  collectionList: document.querySelector("#collection-list"),
};

let activeQuery = "";
let activeResults = [];
let activeFilter = "all";
let activeSort = "relevance";
let activeMode = "public";
let parsedActiveQuery = null;
let companyIndexPromise;
const privateDocuments = [];
const savedQueries = [];
const monitoredTopics = [];
const collectedRecords = new Map();

const modeCopy = {
  public: {
    placeholder: "Search public intelligence",
    eyebrow: "Business intelligence search",
    disclosure: "Queries are sent to the identified public data providers: SEC, Federal Register, USAspending, FEC, ProPublica, Wikimedia, and market data services.",
  },
  private: {
    placeholder: "Search your local documents",
    eyebrow: "Private document search",
    disclosure: "Private searches stay in this browser session. No query or document is sent to an external provider.",
  },
  combined: {
    placeholder: "Search public and private knowledge",
    eyebrow: "Combined intelligence search",
    disclosure: "The query is sent to public data providers; selected local documents remain in this browser and are not uploaded.",
  },
  monitor: {
    placeholder: "Research a topic to monitor",
    eyebrow: "Monitored intelligence",
    disclosure: "Monitor runs a current public-source snapshot. Topics remain only in this browser session; background alerts require a deployed service.",
  },
};

function setClearButtonVisibility() {
  elements.clearButton.classList.toggle("visible", elements.input.value.length > 0);
}

function setMode(mode) {
  activeMode = mode;
  elements.modeButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.mode === mode);
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  });
  elements.input.placeholder = modeCopy[mode].placeholder;
  elements.searchDisclosure.textContent = modeCopy[mode].disclosure;
  elements.privateImport.hidden = !["private", "combined"].includes(mode);
  elements.monitorHome.hidden = mode !== "monitor";
  document.querySelector(".results-toolbar .eyebrow").textContent = modeCopy[mode].eyebrow;
  elements.monitorQueryButton.disabled = mode === "private";
  if (mode === "monitor") renderMonitorHome();
}

function parseSearchQuery(query) {
  const readOperator = (name) => query.match(new RegExp(`(?:^|\\s)${name}:([^\\s]+)`, "i"))?.[1] || "";
  const phrases = [...query.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  const cleanText = query
    .replace(/(?:^|\s)(?:site|filetype|before|after):[^\s]+/gi, " ")
    .replace(/"([^"]+)"/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return {
    text: cleanText || query.trim(),
    phrases,
    site: readOperator("site").toLowerCase(),
    filetype: readOperator("filetype").toLowerCase().replace(/^\./, ""),
    before: readOperator("before"),
    after: readOperator("after"),
  };
}

function recordMatchesAdvancedFilters(record) {
  const query = parsedActiveQuery || parseSearchQuery(activeQuery);
  const searchableText = normalizeText(`${record.title} ${record.description}`);
  const fromDate = elements.dateFrom.value || query.after;
  const toDate = elements.dateTo.value || query.before;
  const recordDate = record.date ? new Date(`${record.date}T00:00:00`).getTime() : null;
  const officialSources = new Set(["market", "sec", "spending", "federal", "tax", "fec"]);

  if (query.site && !record.url.toLowerCase().includes(query.site)) return false;
  if (query.filetype && record.filetype !== query.filetype && !record.url.toLowerCase().includes(`.${query.filetype}`)) return false;
  if (fromDate && recordDate && recordDate < new Date(`${fromDate}T00:00:00`).getTime()) return false;
  if (toDate && recordDate && recordDate > new Date(`${toDate}T23:59:59`).getTime()) return false;
  if (elements.authorityFilter.value === "official" && !officialSources.has(record.sourceKey)) return false;
  if (elements.authorityFilter.value === "private" && record.sourceKey !== "private") return false;

  const requiredPhrases = elements.exactFilter.checked
    ? [query.text, ...query.phrases]
    : query.phrases;
  return requiredPhrases.every((phrase) => searchableText.includes(normalizeText(phrase)));
}

async function importPrivateFiles(files) {
  const acceptedFiles = [...files].filter((file) => /\.(txt|md|csv|json|html?)$/i.test(file.name));
  const imported = await Promise.all(acceptedFiles.map(async (file) => ({
    id: `private-${file.name}-${file.lastModified}-${file.size}`,
    name: file.name,
    text: stripMarkup(await file.text()),
    size: file.size,
    date: new Date(file.lastModified).toISOString().slice(0, 10),
    filetype: file.name.split(".").pop().toLowerCase(),
    url: URL.createObjectURL(file),
  })));
  imported.forEach((document) => {
    const existingIndex = privateDocuments.findIndex((item) => item.id === document.id);
    if (existingIndex >= 0) URL.revokeObjectURL(document.url);
    else privateDocuments.push(document);
  });
  elements.privateFileStatus.textContent = privateDocuments.length
    ? `${privateDocuments.length} local ${privateDocuments.length === 1 ? "document" : "documents"} ready. Nothing was uploaded.`
    : "No supported files were selected. Use TXT, MD, CSV, JSON, or HTML.";
}

function createRelevantPassage(text, query) {
  const normalizedQuery = normalizeText(query);
  const normalizedDocument = normalizeText(text);
  const normalizedIndex = normalizedDocument.indexOf(normalizedQuery);
  const terms = normalizedQuery.split(" ").filter((term) => term.length > 2);
  const fallbackIndex = terms.reduce((found, term) => found >= 0 ? found : normalizedDocument.indexOf(term), -1);
  const approximateIndex = normalizedIndex >= 0 ? normalizedIndex : fallbackIndex;
  const start = Math.max(0, approximateIndex - 180);
  const passage = text.slice(start, start + 520).trim();
  return `${start > 0 ? "…" : ""}${passage}${start + 520 < text.length ? "…" : ""}`;
}

async function searchPrivateDocuments(query) {
  const normalizedQuery = normalizeText(query);
  const terms = normalizedQuery.split(" ").filter((term) => term.length > 1);
  return privateDocuments
    .filter((document) => terms.every((term) => normalizeText(`${document.name} ${document.text}`).includes(term)))
    .map((document) => ({
      id: document.id,
      sourceKey: "private",
      sourceName: "Private session",
      category: `${document.filetype.toUpperCase()} document`,
      title: document.name,
      description: createRelevantPassage(document.text, query),
      url: document.url,
      meta: [`Local file`, formatDate(document.date), `${Math.max(1, Math.round(document.size / 1024))} KB`].join(" · "),
      date: document.date,
      filetype: document.filetype,
      private: true,
    }));
}

function setActiveView(viewName) {
  const showImages = viewName === "images";
  elements.visualsTab.classList.toggle("active", showImages);
  elements.visualsTab.setAttribute("aria-selected", String(showImages));
  elements.resultsLayout.hidden = showImages || activeResults.length === 0;
  elements.visualGrid.hidden = !showImages || activeResults.length === 0;
  document.querySelectorAll(".source-filter[data-source]").forEach((filter) => {
    filter.classList.toggle("active", !showImages && filter.dataset.source === activeFilter);
  });
}

function stripMarkup(value = "") {
  const parsed = new DOMParser().parseFromString(value, "text/html");
  return parsed.body.textContent?.replace(/\s+/g, " ").trim() || "";
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function formatCurrency(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "Amount undisclosed";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: amount >= 1_000_000 ? "compact" : "standard",
    maximumFractionDigits: amount >= 1_000_000 ? 1 : 0,
  }).format(amount);
}

function normalizeText(value = "") {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function scoreRecord(record, query) {
  const normalizedQuery = normalizeText(query);
  const title = normalizeText(record.title);
  const description = normalizeText(record.description);
  const meta = normalizeText(record.meta);
  const tokens = normalizedQuery.split(" ").filter((token) => token.length > 1);
  let score = 0;

  if (title === normalizedQuery) score += 220;
  if (title.startsWith(normalizedQuery)) score += 130;
  else if (title.includes(normalizedQuery)) score += 85;
  if (description.includes(normalizedQuery)) score += 28;
  if (meta.includes(normalizedQuery)) score += 18;
  score += tokens.reduce((total, token) => total + (title.includes(token) ? 16 : 0), 0);
  score += tokens.reduce((total, token) => total + (description.includes(token) ? 4 : 0), 0);

  const sourceWeights = { private: 45, market: 40, sec: 12, spending: 10, tax: 9, federal: 8, fec: 8, wikipedia: 6 };
  score += sourceWeights[record.sourceKey] || 0;
  if (record.exactCompany) score += 300;
  return score;
}

function sortRecords(records) {
  return [...records].sort((first, second) => {
    if (activeSort === "newest") {
      const dateDifference = new Date(second.date || 0) - new Date(first.date || 0);
      if (dateDifference) return dateDifference;
    }
    if (activeSort === "largest") {
      const amountDifference = (second.amount || 0) - (first.amount || 0);
      if (amountDifference) return amountDifference;
    }
    return (second.relevance || 0) - (first.relevance || 0);
  });
}

function getVisibleResults() {
  const advancedFiltered = activeResults.filter(recordMatchesAdvancedFilters);
  const filtered = activeFilter === "all"
    ? advancedFiltered
    : advancedFiltered.filter((record) => record.sourceKey === activeFilter);
  return sortRecords(filtered);
}

async function findPublicCompany(query) {
  companyIndexPromise ||= requestJson("https://www.sec.gov/files/company_tickers.json");
  const companies = await companyIndexPromise;
  const normalizedQuery = normalizeText(query);
  return Object.values(companies)
    .map((entry) => ({ ...entry, normalizedTitle: normalizeText(entry.title) }))
    .sort((first, second) => {
      const score = (entry) => {
        if (entry.ticker.toLowerCase() === normalizedQuery || entry.normalizedTitle === normalizedQuery) return 2;
        return entry.normalizedTitle.startsWith(normalizedQuery) ? 1 : 0;
      };
      return score(second) - score(first);
    })
    .find((entry) => entry.ticker.toLowerCase() === normalizedQuery || entry.normalizedTitle.includes(normalizedQuery));
}

async function requestJson(url, options) {
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    ...options,
  });
  if (!response.ok) throw new Error(`${response.status} from ${url}`);
  return response.json();
}

async function searchWikipedia(query) {
  const company = await findPublicCompany(query).catch(() => null);
  const searchQuery = company?.ticker.toLowerCase() === normalizeText(query) ? company.title : query;
  const parameters = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: searchQuery,
    gsrlimit: "8",
    prop: "pageimages|extracts|info",
    inprop: "url",
    piprop: "thumbnail",
    pithumbsize: "720",
    exintro: "1",
    explaintext: "1",
    exsentences: "3",
    format: "json",
    origin: "*",
  });
  const data = await requestJson(`https://en.wikipedia.org/w/api.php?${parameters}`);
  return Object.values(data.query?.pages || {})
    .sort((first, second) => (first.index ?? 999) - (second.index ?? 999))
    .map((page) => ({
      id: `wiki-${page.pageid}`,
      sourceKey: "wikipedia",
      sourceName: "Wikipedia",
      category: "Reference",
      title: page.title,
      description: page.extract || "Open this reference for an overview and related sources.",
      url: page.fullurl || `https://en.wikipedia.org/?curid=${page.pageid}`,
      meta: "Public reference",
      image: page.thumbnail?.source || "",
    }));
}

async function searchFederalRegister(query) {
  const parameters = new URLSearchParams({
    per_page: "6",
    order: "newest",
    "conditions[term]": query,
  });
  const data = await requestJson(`https://www.federalregister.gov/api/v1/documents.json?${parameters}`);
  return (data.results || []).map((record) => ({
    id: `federal-${record.document_number}`,
    sourceKey: "federal",
    sourceName: "Federal Register",
    category: record.type || "Government record",
    title: record.title,
    description: stripMarkup(record.abstract || record.excerpts || "Federal rule, notice, or proposed action."),
    url: record.html_url,
    meta: [record.agencies?.[0]?.name, formatDate(record.publication_date)].filter(Boolean).join(" · "),
    date: record.publication_date,
  }));
}

function createSecUrl(hit) {
  const filing = hit._source || {};
  const [accession, fileName] = String(hit._id || "").split(":");
  const cik = String(filing.ciks?.[0] || "").replace(/^0+/, "");
  if (!cik || !accession || !fileName) return "https://www.sec.gov/edgar/search/";
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replaceAll("-", "")}/${fileName}`;
}

async function searchSec(query) {
  const company = await findPublicCompany(query);

  if (company) {
    const cik = String(company.cik_str).padStart(10, "0");
    const submission = await requestJson(`https://data.sec.gov/submissions/CIK${cik}.json`);
    const recent = submission.filings?.recent || {};
    const preferredForms = ["10-K", "10-Q", "8-K", "DEF 14A", "4", "13D", "13G", "S-1"];
    const filings = (recent.form || []).map((form, index) => ({
      form,
      accession: recent.accessionNumber?.[index],
      document: recent.primaryDocument?.[index],
      date: recent.filingDate?.[index],
      reportDate: recent.reportDate?.[index],
      description: recent.primaryDocDescription?.[index],
    }));
    const selected = [];
    preferredForms.forEach((form) => {
      const limit = form === "8-K" ? 2 : 1;
      selected.push(...filings.filter((filing) => filing.form === form).slice(0, limit));
    });
    return selected.filter((filing) => filing.accession && filing.document).slice(0, 7).map((filing) => ({
      id: `sec-${filing.accession}-${filing.document}`,
      sourceKey: "sec",
      sourceName: "SEC EDGAR",
      category: `${company.ticker} company filing`,
      title: `${company.title} — ${filing.form}`,
      description: filing.description || `${filing.form} filed by ${company.title}.`,
      url: `https://www.sec.gov/Archives/edgar/data/${company.cik_str}/${filing.accession.replaceAll("-", "")}/${filing.document}`,
      meta: [company.ticker, formatDate(filing.date), filing.reportDate ? `Period ${formatDate(filing.reportDate)}` : ""].filter(Boolean).join(" · "),
      date: filing.date,
      exactCompany: true,
    }));
  }

  const parameters = new URLSearchParams({ q: query, from: "0", size: "6" });
  const data = await requestJson(`https://efts.sec.gov/LATEST/search-index?${parameters}`);
  return (data.hits?.hits || []).slice(0, 6).map((hit) => {
    const filing = hit._source || {};
    const company = String(filing.display_names?.[0] || "SEC registrant").replace(/\s*\(CIK.*$/i, "").trim();
    const form = filing.form || filing.root_forms?.[0] || "Filing";
    const filed = formatDate(filing.file_date);
    return {
      id: `sec-${hit._id}`,
      sourceKey: "sec",
      sourceName: "SEC EDGAR",
      category: "Company filing",
      title: `${company} — ${form}`,
      description: `${filing.file_description || `${form} filing`} submitted to the U.S. Securities and Exchange Commission${filed ? ` on ${filed}` : ""}.`,
      url: createSecUrl(hit),
      meta: [form, filed, filing.biz_locations?.[0]].filter(Boolean).join(" · "),
      date: filing.file_date,
    };
  });
}

async function searchMarketData(query) {
  const company = await findPublicCompany(query);
  if (!company) return [];
  const data = await requestJson(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(company.ticker)}?range=5d&interval=1d`,
  );
  const meta = data.chart?.result?.[0]?.meta;
  if (!meta || !Number.isFinite(meta.regularMarketPrice)) return [];
  const change = meta.regularMarketPrice - meta.chartPreviousClose;
  const changePercent = meta.chartPreviousClose ? (change / meta.chartPreviousClose) * 100 : 0;
  const direction = change >= 0 ? "up" : "down";
  return [{
    id: `market-${company.ticker}`,
    sourceKey: "market",
    sourceName: "Market data",
    category: `${meta.fullExchangeName || meta.exchangeName} · ${company.ticker}`,
    title: `${meta.longName || company.title} (${company.ticker})`,
    description: `${formatCurrency(meta.regularMarketPrice)} per share, ${direction} ${Math.abs(changePercent).toFixed(2)}% from the prior close. Day range ${formatCurrency(meta.regularMarketDayLow)}–${formatCurrency(meta.regularMarketDayHigh)}; 52-week range ${formatCurrency(meta.fiftyTwoWeekLow)}–${formatCurrency(meta.fiftyTwoWeekHigh)}.`,
    url: `https://finance.yahoo.com/quote/${encodeURIComponent(company.ticker)}/`,
    meta: [`Volume ${new Intl.NumberFormat("en-US", { notation: "compact" }).format(meta.regularMarketVolume || 0)}`, meta.currency, meta.fullExchangeName || meta.exchangeName].filter(Boolean).join(" · "),
    date: new Date((meta.regularMarketTime || 0) * 1000).toISOString().slice(0, 10),
    exactCompany: true,
  }];
}

async function searchUsaSpending(query) {
  const endDate = new Date();
  const startDate = new Date(endDate);
  startDate.setFullYear(endDate.getFullYear() - 5);
  const formatIsoDate = (date) => date.toISOString().slice(0, 10);
  const data = await requestJson("https://api.usaspending.gov/api/v2/search/spending_by_award/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      filters: {
        time_period: [{ start_date: formatIsoDate(startDate), end_date: formatIsoDate(endDate) }],
        award_type_codes: ["A", "B", "C", "D"],
        keywords: [query],
      },
      fields: ["Award ID", "Recipient Name", "Award Amount", "Awarding Agency", "Start Date", "End Date", "Description"],
      page: 1,
      limit: 6,
      subawards: false,
    }),
  });
  return (data.results || []).map((award) => ({
    id: `spending-${award.internal_id}`,
    sourceKey: "spending",
    sourceName: "USAspending",
    category: "Federal contract",
    title: `${award["Recipient Name"] || "Recipient"} — ${formatCurrency(award["Award Amount"])}`,
    description: award.Description || "Federal contract award record.",
    url: award.generated_internal_id
      ? `https://www.usaspending.gov/award/${encodeURIComponent(award.generated_internal_id)}/`
      : "https://www.usaspending.gov/search",
    meta: [award["Awarding Agency"], formatDate(award["Start Date"]), award["Award ID"]].filter(Boolean).join(" · "),
    amount: Number(award["Award Amount"]),
    recipient: award["Recipient Name"],
    agency: award["Awarding Agency"],
  }));
}

async function searchNonprofitTaxRecords(query) {
  const search = await requestJson(
    `https://projects.propublica.org/nonprofits/api/v2/search.json?q=${encodeURIComponent(query)}`,
  );
  const organizations = (search.organizations || []).slice(0, 4);
  const details = await Promise.allSettled(
    organizations.map((organization) => requestJson(
      `https://projects.propublica.org/nonprofits/api/v2/organizations/${organization.ein}.json`,
    )),
  );
  return organizations.map((organization, index) => {
    const detail = details[index].status === "fulfilled" ? details[index].value : {};
    const profile = detail.organization || organization;
    const filing = detail.filings_with_data?.[0];
    const revenue = filing?.totrevenue ?? profile.revenue_amount ?? profile.income_amount;
    const assets = filing?.totassetsend ?? profile.asset_amount;
    const taxYear = filing?.tax_yr || String(profile.tax_period || "").slice(0, 4);
    const financials = [
      Number.isFinite(Number(revenue)) ? `${formatCurrency(revenue)} revenue` : "",
      Number.isFinite(Number(assets)) ? `${formatCurrency(assets)} assets` : "",
    ].filter(Boolean).join(" and ");
    return {
      id: `tax-${organization.ein}`,
      sourceKey: "tax",
      sourceName: "IRS-derived 990 data",
      category: "Tax-exempt organization",
      title: profile.name || organization.name,
      description: financials
        ? `Latest available nonprofit filing reports ${financials}.`
        : "Tax-exempt organization record sourced from public IRS filings.",
      url: `https://projects.propublica.org/nonprofits/organizations/${organization.ein}`,
      meta: [
        `EIN ${organization.strein || organization.ein}`,
        [profile.city, profile.state].filter(Boolean).join(", "),
        taxYear ? `Tax year ${taxYear}` : "",
      ].filter(Boolean).join(" · "),
      revenue: Number(revenue),
      assets: Number(assets),
    };
  });
}

async function searchFec(query) {
  const parameters = new URLSearchParams({ api_key: "DEMO_KEY", q: query, per_page: "4" });
  const data = await requestJson(`https://api.open.fec.gov/v1/candidates/search/?${parameters}`);
  return (data.results || []).slice(0, 4).map((candidate) => ({
    id: `fec-${candidate.candidate_id}`,
    sourceKey: "fec",
    sourceName: "Federal Election Commission",
    category: "Political candidate",
    title: candidate.name,
    description: `${candidate.party_full || "Political"} candidate for ${candidate.office_full || "federal office"}${candidate.state ? ` in ${candidate.state}` : ""}. ${candidate.incumbent_challenge_full || "Candidate"} status in the public FEC record.`,
    url: `https://www.fec.gov/data/candidate/${candidate.candidate_id}/`,
    meta: [candidate.candidate_id, candidate.active_through ? `Active through ${candidate.active_through}` : ""].filter(Boolean).join(" · "),
  }));
}

function renderDatabaseDock(query) {
  const databaseLinks = [
    ["SEC EDGAR", "Company filings", `https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(query)}`],
    ["USAspending", "Awards & buyers", "https://www.usaspending.gov/search"],
    ["Federal Register", "Rules & policy", `https://www.federalregister.gov/documents/search?conditions%5Bterm%5D=${encodeURIComponent(query)}`],
    ["IRS TEOS", "Tax-exempt records", "https://apps.irs.gov/app/eos/"],
    ["FEC", "Political money", `https://www.fec.gov/data/receipts/individual-contributions/?contributor_name=${encodeURIComponent(query)}`],
    ["SAM.gov", "Vendors & opportunities", `https://sam.gov/search/?index=opp&keywords=${encodeURIComponent(query)}`],
    ["FINRA", "Broker records", "https://brokercheck.finra.org/"],
  ];
  elements.databaseDock.replaceChildren();
  databaseLinks.forEach(([name, detail, url]) => {
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.referrerPolicy = "no-referrer";
    const label = document.createElement("strong");
    label.textContent = name;
    const description = document.createElement("span");
    description.textContent = detail;
    link.append(label, description);
    elements.databaseDock.append(link);
  });
  elements.databasePanel.hidden = false;
}

function renderResearchPaths(query) {
  const paths = [
    ["Competitors", `${query} competitors`],
    ["Leadership", `${query} executives leadership`],
    ["Acquisitions", `${query} acquisitions`],
    ["Risks", `${query} business risks`],
    ["Federal buyers", `${query} federal contracts`],
  ];
  elements.researchPaths.replaceChildren();
  const label = document.createElement("span");
  label.textContent = "Research next";
  elements.researchPaths.append(label);
  paths.forEach(([text, nextQuery]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.query = nextQuery;
    button.textContent = text;
    elements.researchPaths.append(button);
  });
  elements.researchPaths.hidden = false;
}

function renderResultList(results) {
  elements.resultsList.replaceChildren();

  if (results.length === 0) {
    const empty = document.createElement("div");
    empty.className = "filtered-empty";
    empty.textContent = "No matching records were returned for this view.";
    elements.resultsList.append(empty);
    return;
  }

  results.forEach((record, index) => {
    const result = document.createElement("article");
    result.className = "result-item";
    result.dataset.source = record.sourceKey;
    result.style.animationDelay = `${Math.min(index * 45, 300)}ms`;

    const sourceRow = document.createElement("div");
    sourceRow.className = "result-source-row";
    const sourceMark = document.createElement("span");
    sourceMark.className = "source-mark";
    sourceMark.textContent = record.sourceName.slice(0, 1);
    const source = document.createElement("p");
    source.className = "result-source";
    source.textContent = `${record.sourceName} · ${record.category}`;
    const access = document.createElement("span");
    access.className = `access-label ${record.private ? "private" : "public"}`;
    access.textContent = record.private ? "Session private" : "Public source";
    sourceRow.append(sourceMark, source, access);

    const heading = document.createElement("h3");
    const link = document.createElement("a");
    link.href = record.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.referrerPolicy = "no-referrer";
    link.textContent = record.title;
    heading.append(link);

    const summary = document.createElement("p");
    summary.textContent = record.description;

    const meta = document.createElement("span");
    meta.className = "result-record-meta";
    meta.textContent = record.meta;

    const url = document.createElement("span");
    url.className = "result-link";
    url.textContent = record.private ? "Local browser document" : record.url.replace(/^https?:\/\//, "");

    const resultTools = document.createElement("div");
    resultTools.className = "result-tools";
    const why = document.createElement("details");
    why.className = "why-result";
    const whyLabel = document.createElement("summary");
    whyLabel.textContent = "Why this result";
    const whyText = document.createElement("p");
    const titleMatch = normalizeText(record.title).includes(normalizeText(parsedActiveQuery?.text || activeQuery));
    const authorityReason = record.private
      ? "It is available only from documents selected in this browser session."
      : ["market", "sec", "spending", "federal", "tax", "fec"].includes(record.sourceKey)
        ? "It comes from an official, regulatory, or structured public-data source."
        : "It provides relevant public background information.";
    whyText.textContent = `${titleMatch ? "The title directly matches the query. " : "The retrieved passage contains matching query terms. "}${authorityReason}${record.date ? ` The record is dated ${formatDate(record.date)}.` : ""}`;
    why.append(whyLabel, whyText);

    const citation = document.createElement("button");
    citation.type = "button";
    citation.className = "record-action";
    citation.dataset.action = "cite";
    citation.dataset.recordId = record.id;
    citation.textContent = "Copy citation";

    const collect = document.createElement("button");
    collect.type = "button";
    collect.className = "record-action";
    collect.dataset.action = "collect";
    collect.dataset.recordId = record.id;
    collect.textContent = collectedRecords.has(record.id) ? "Collected" : "Add to workspace";

    resultTools.append(why, citation, collect);

    result.append(sourceRow, heading, summary);
    if (record.meta) result.append(meta);
    result.append(url, resultTools);
    elements.resultsList.append(result);
  });
}

function renderVisuals(results) {
  elements.visualGrid.replaceChildren();
  const visualResults = results.filter((record) => record.image);
  elements.visualsTab.disabled = visualResults.length === 0;

  visualResults.forEach((record, index) => {
      const visualLink = document.createElement("a");
      visualLink.className = "visual-item";
      visualLink.href = record.url;
      visualLink.target = "_blank";
      visualLink.rel = "noopener noreferrer";
      visualLink.referrerPolicy = "no-referrer";
      visualLink.style.animationDelay = `${Math.min(index * 45, 300)}ms`;

      const frame = document.createElement("div");
      frame.className = "visual-frame";
      const image = document.createElement("img");
      image.src = record.image;
      image.alt = "";
      image.loading = "lazy";
      image.referrerPolicy = "no-referrer";
      frame.append(image);

      const visualTitle = document.createElement("h3");
      visualTitle.textContent = record.title;
      visualLink.append(frame, visualTitle);
      elements.visualGrid.append(visualLink);
  });
}

function appendSummarySection(title, text, supportingRecord) {
  const section = document.createElement("section");
  section.className = "summary-section";
  const heading = document.createElement("h4");
  heading.textContent = title;
  const body = document.createElement("p");
  body.textContent = text;
  section.append(heading, body);
  if (supportingRecord) {
    const citation = document.createElement("a");
    citation.href = supportingRecord.url;
    citation.target = "_blank";
    citation.rel = "noopener noreferrer";
    citation.referrerPolicy = "no-referrer";
    citation.className = "summary-citation";
    citation.textContent = `Source: ${supportingRecord.sourceName}`;
    section.append(citation);
  }
  elements.memoContent.append(section);
}

function renderSummary(results) {
  elements.memoContent.replaceChildren();
  const bySource = Object.groupBy
    ? Object.groupBy(results, (record) => record.sourceKey)
    : results.reduce((groups, record) => {
        (groups[record.sourceKey] ||= []).push(record);
        return groups;
      }, {});
  const sourceCount = Object.keys(bySource).length;
  const coverageRecordLabel = results.length === 1 ? "record" : "records";
  appendSummarySection(
    "Coverage",
    `Cookies reviewed ${results.length} ${coverageRecordLabel} across ${sourceCount} ${sourceCount === 1 ? "source" : "sources"} for “${activeQuery}”.`,
  );

  const overview = bySource.wikipedia?.[0];
  if (overview) appendSummarySection("Overview", overview.description, overview);

  const privateRecord = bySource.private?.[0];
  if (privateRecord) appendSummarySection("Internal evidence", `${privateRecord.title}. ${privateRecord.description}`, privateRecord);

  const contract = bySource.spending?.[0];
  if (contract) {
    appendSummarySection(
      "Commercial signal",
      `${contract.agency || "A federal buyer"} awarded ${formatCurrency(contract.amount)} to ${contract.recipient || "the listed recipient"}. ${contract.description}`,
      contract,
    );
  }

  const filing = bySource.sec?.[0];
  if (filing) appendSummarySection("Company signal", `${filing.title}. ${filing.description}`, filing);

  const market = bySource.market?.[0];
  if (market) appendSummarySection("Market snapshot", `${market.title}. ${market.description}`, market);

  const policy = bySource.federal?.[0];
  if (policy) appendSummarySection("Policy signal", `${policy.title}. ${policy.description}`, policy);

  const taxRecord = bySource.tax?.[0];
  if (taxRecord) appendSummarySection("Tax-exempt signal", `${taxRecord.title}. ${taxRecord.description}`, taxRecord);

  const politicalRecord = bySource.fec?.[0];
  if (politicalRecord) appendSummarySection("Political signal", `${politicalRecord.title}. ${politicalRecord.description}`, politicalRecord);

  const coverage = document.createElement("div");
  coverage.className = "summary-coverage";
  [
    ["Private", bySource.private?.length || 0],
    ["Markets", bySource.market?.length || 0],
    ["SEC", bySource.sec?.length || 0],
    ["Government", bySource.federal?.length || 0],
    ["Contracts", bySource.spending?.length || 0],
    ["Tax", bySource.tax?.length || 0],
    ["Politics", bySource.fec?.length || 0],
    ["Reference", bySource.wikipedia?.length || 0],
  ].forEach(([label, count]) => {
    const item = document.createElement("span");
    item.textContent = `${label} ${count}`;
    coverage.append(item);
  });
  const note = document.createElement("p");
  note.className = "memo-source";
  note.textContent = "Retrieved facts are linked to their sources. Summary labels are generated from those records and may omit context; verify consequential decisions in the original documents.";
  elements.memoContent.append(coverage, note);
}

function renderResults(results) {
  renderResultList(getVisibleResults());
  renderVisuals(results);
  renderSummary(results);
  updateFilterCounts();
  updateVisibleCount();
}

function updateFilterCounts() {
  const filteredResults = activeResults.filter(recordMatchesAdvancedFilters);
  const counts = filteredResults.reduce((totals, record) => {
    totals[record.sourceKey] = (totals[record.sourceKey] || 0) + 1;
    return totals;
  }, {});
  document.querySelectorAll(".source-filter[data-source]").forEach((button) => {
    const count = button.dataset.source === "all" ? filteredResults.length : counts[button.dataset.source] || 0;
    button.textContent = `${button.dataset.label} ${count}`;
    button.disabled = count === 0;
  });
}

function updateVisibleCount() {
  const visibleCount = getVisibleResults().length;
  const recordLabel = visibleCount === 1 ? "record" : "records";
  elements.resultsCount.textContent = activeFilter === "all"
    ? `${visibleCount} ${recordLabel}`
    : `${visibleCount} ${recordLabel} in this view`;
}

function refreshFilteredResults() {
  const visibleResults = getVisibleResults();
  renderResultList(visibleResults);
  renderSummary(visibleResults);
  updateFilterCounts();
  updateVisibleCount();
}

function exportVisibleResults() {
  const rows = [["Source", "Category", "Title", "Summary", "Record details", "URL"]];
  getVisibleResults().forEach((record) => {
    rows.push([record.sourceName, record.category, record.title, record.description, record.meta, record.url]);
  });
  const csv = rows
    .map((row) => row.map((cell) => `"${String(cell || "").replaceAll('"', '""')}"`).join(","))
    .join("\r\n");
  const link = document.createElement("a");
  const downloadUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.href = downloadUrl;
  link.download = `cookies-${normalizeText(activeQuery).replaceAll(" ", "-") || "research"}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
}

async function copySummary() {
  const summary = `Cookies research summary: ${activeQuery}\n\n${elements.memoContent.innerText}`;
  try {
    await navigator.clipboard.writeText(summary);
    elements.copySummaryButton.textContent = "Copied";
    setTimeout(() => { elements.copySummaryButton.textContent = "Copy"; }, 1600);
  } catch {
    elements.copySummaryButton.textContent = "Select text";
    window.getSelection()?.selectAllChildren(elements.memoContent);
  }
}

function addUniqueQuery(collection, query) {
  if (!collection.some((item) => normalizeText(item.query) === normalizeText(query))) {
    collection.unshift({ query, createdAt: new Date() });
  }
  updateWorkspace();
}

function createWorkspaceItem(title, detail, actions = []) {
  const item = document.createElement("div");
  item.className = "workspace-item";
  const text = document.createElement("div");
  const heading = document.createElement("strong");
  heading.textContent = title;
  const metadata = document.createElement("span");
  metadata.textContent = detail;
  text.append(heading, metadata);
  const controls = document.createElement("div");
  actions.forEach(({ label, action, value }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.workspaceAction = action;
    button.dataset.value = value;
    button.textContent = label;
    controls.append(button);
  });
  item.append(text, controls);
  return item;
}

function renderWorkspaceList(container, items, emptyText, type) {
  container.replaceChildren();
  if (items.length === 0) {
    const empty = document.createElement("p");
    empty.className = "workspace-empty";
    empty.textContent = emptyText;
    container.append(empty);
    return;
  }
  items.forEach((item) => {
    const title = type === "record" ? item.title : item.query;
    const detail = type === "record"
      ? `${item.sourceName} · ${item.private ? "Session private" : "Public"}`
      : `Added ${new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(item.createdAt)}`;
    container.append(createWorkspaceItem(title, detail, [
      { label: type === "record" ? "Open" : "Run", action: `run-${type}`, value: type === "record" ? item.id : item.query },
      { label: "Remove", action: `remove-${type}`, value: type === "record" ? item.id : item.query },
    ]));
  });
}

function renderMonitorHome() {
  elements.monitorHomeList.replaceChildren();
  if (monitoredTopics.length === 0) {
    const empty = document.createElement("span");
    empty.textContent = "No topics are monitored in this session.";
    elements.monitorHomeList.append(empty);
    return;
  }
  monitoredTopics.forEach((topic) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.monitorQuery = topic.query;
    button.textContent = topic.query;
    elements.monitorHomeList.append(button);
  });
}

function updateWorkspace() {
  const collected = [...collectedRecords.values()];
  renderWorkspaceList(elements.savedQueryList, savedQueries, "No saved queries yet.", "query");
  renderWorkspaceList(elements.monitorList, monitoredTopics, "No monitored topics yet.", "monitor");
  renderWorkspaceList(elements.collectionList, collected, "No collected records yet.", "record");
  elements.workspaceCount.textContent = savedQueries.length + monitoredTopics.length + collected.length;
  renderMonitorHome();
}

async function copyRecordCitation(record) {
  const accessDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(new Date());
  const citation = `${record.sourceName}. “${record.title}.” ${record.url} (accessed ${accessDate}).`;
  await navigator.clipboard.writeText(citation);
}

function renderEmptyState() {
  elements.resultsList.replaceChildren();
  const empty = document.createElement("div");
  empty.className = "empty-state";
  const heading = document.createElement("h3");
  heading.textContent = "No exact references found.";
  const message = document.createElement("p");
  message.textContent = "Try a broader company name, market, person, or location.";
  empty.append(heading, message);
  elements.resultsList.append(empty);
}

async function runSearch(query) {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    elements.input.focus();
    return;
  }

  activeQuery = trimmedQuery;
  parsedActiveQuery = parseSearchQuery(trimmedQuery);
  activeResults = [];
  activeFilter = "all";
  activeSort = "relevance";
  elements.sort.value = "relevance";
  elements.input.value = trimmedQuery;
  if (parsedActiveQuery.after) elements.dateFrom.value = parsedActiveQuery.after;
  if (parsedActiveQuery.before) elements.dateTo.value = parsedActiveQuery.before;
  setClearButtonVisibility();
  elements.stage.classList.add("compact");
  elements.resultsView.hidden = false;
  elements.resultsTitle.textContent = `“${trimmedQuery}”`;
  elements.resultsCount.textContent = "Consulting the index";
  elements.databaseStatus.textContent = "Checking public databases";
  elements.loadingState.hidden = false;
  elements.errorState.hidden = true;
  elements.resultsLayout.hidden = true;
  elements.visualGrid.hidden = true;
  elements.sourceBar.hidden = true;
  elements.researchPaths.hidden = true;
  elements.advancedPanel.hidden = true;
  elements.databasePanel.hidden = true;
  elements.databasePanel.open = false;
  setActiveView("results");
  elements.resultsView.scrollIntoView({ behavior: "smooth", block: "start" });

  try {
    const publicProviders = [
      searchWikipedia,
      searchMarketData,
      searchSec,
      searchFederalRegister,
      searchUsaSpending,
      searchNonprofitTaxRecords,
      searchFec,
    ];
    const providers = activeMode === "private"
      ? [searchPrivateDocuments]
      : activeMode === "combined"
        ? [...publicProviders, searchPrivateDocuments]
        : publicProviders;
    if (activeMode === "monitor") addUniqueQuery(monitoredTopics, trimmedQuery);
    const responses = await Promise.allSettled(providers.map((provider) => provider(parsedActiveQuery.text)));
    const failedProviders = responses.filter((response) => response.status === "rejected");
    failedProviders.forEach((response) => console.warn("Search provider unavailable:", response.reason));
    activeResults = responses.flatMap((response) => response.status === "fulfilled" ? response.value : []);
    activeResults.forEach((record) => { record.relevance = scoreRecord(record, trimmedQuery); });
    activeResults = sortRecords(activeResults);
    elements.loadingState.hidden = true;

    if (activeResults.length === 0) {
      renderEmptyState();
      elements.resultsCount.textContent = activeMode === "private" ? "No matching private documents" : "No records found";
      elements.databaseStatus.textContent = activeMode === "private"
        ? `${privateDocuments.length} local ${privateDocuments.length === 1 ? "document" : "documents"} checked · no network requests`
        : `${providers.length - failedProviders.length} sources responded`;
      elements.resultsLayout.hidden = false;
      document.querySelector("#research-memo").hidden = true;
      if (activeMode !== "private") {
        renderDatabaseDock(parsedActiveQuery.text);
        renderResearchPaths(parsedActiveQuery.text);
      }
      elements.advancedPanel.hidden = false;
      return;
    }

    document.querySelector("#research-memo").hidden = false;
    document.querySelectorAll(".source-filter").forEach((button) => {
      button.classList.toggle("active", button.dataset.source === "all");
    });
    renderResults(activeResults);
    if (activeMode !== "private") {
      renderDatabaseDock(parsedActiveQuery.text);
      renderResearchPaths(parsedActiveQuery.text);
    }
    const availableSources = new Set(activeResults.map((result) => result.sourceKey)).size;
    updateVisibleCount();
    elements.databaseStatus.textContent = activeMode === "private"
      ? `${privateDocuments.length} local ${privateDocuments.length === 1 ? "document" : "documents"} checked · no network requests`
      : activeMode === "combined"
        ? `${availableSources} sources · ${privateDocuments.length} local ${privateDocuments.length === 1 ? "document" : "documents"} available`
        : `${availableSources} live sources responded${failedProviders.length ? ` · ${failedProviders.length} unavailable` : ""}`;
    elements.resultsLayout.hidden = false;
    elements.sourceBar.hidden = false;
    elements.advancedPanel.hidden = false;
  } catch (error) {
    console.error("Cookies search failed:", error);
    elements.loadingState.hidden = true;
    elements.errorState.hidden = false;
    elements.resultsCount.textContent = "Search unavailable";
  }
}

elements.form.addEventListener("submit", (event) => {
  event.preventDefault();
  runSearch(elements.input.value);
});

elements.modeButtons.forEach((button) => {
  button.addEventListener("click", () => setMode(button.dataset.mode));
});

elements.privateFiles.addEventListener("change", async () => {
  await importPrivateFiles(elements.privateFiles.files);
  elements.privateFiles.value = "";
});

elements.input.addEventListener("input", setClearButtonVisibility);

elements.clearButton.addEventListener("click", () => {
  elements.input.value = "";
  setClearButtonVisibility();
  elements.input.focus();
});

elements.visualsTab.addEventListener("click", () => setActiveView("images"));
elements.retryButton.addEventListener("click", () => runSearch(activeQuery));
elements.exportButton.addEventListener("click", exportVisibleResults);
elements.printButton.addEventListener("click", () => window.print());
elements.copySummaryButton.addEventListener("click", copySummary);
elements.saveQueryButton.addEventListener("click", () => {
  if (!activeQuery) return;
  addUniqueQuery(savedQueries, activeQuery);
  elements.saveQueryButton.textContent = "Saved";
  setTimeout(() => { elements.saveQueryButton.textContent = "Save query"; }, 1400);
});
elements.monitorQueryButton.addEventListener("click", () => {
  if (!activeQuery) return;
  addUniqueQuery(monitoredTopics, activeQuery);
  elements.monitorQueryButton.textContent = "Monitoring";
  setTimeout(() => { elements.monitorQueryButton.textContent = "Monitor query"; }, 1400);
});
elements.workspaceButton.addEventListener("click", () => {
  updateWorkspace();
  elements.workspaceDialog.showModal();
});
elements.workspaceClose.addEventListener("click", () => elements.workspaceDialog.close());
elements.workspaceDialog.addEventListener("click", (event) => {
  if (event.target === elements.workspaceDialog) elements.workspaceDialog.close();
});
elements.sort.addEventListener("change", () => {
  activeSort = elements.sort.value;
  renderResultList(getVisibleResults());
});

[elements.dateFrom, elements.dateTo, elements.authorityFilter, elements.exactFilter].forEach((control) => {
  control.addEventListener("change", refreshFilteredResults);
});

elements.researchPaths.addEventListener("click", (event) => {
  const button = event.target.closest("[data-query]");
  if (button) runSearch(button.dataset.query);
});

elements.sourceFilters.addEventListener("click", (event) => {
  const button = event.target.closest("[data-source]");
  if (!button) return;
  activeFilter = button.dataset.source;
  setActiveView("results");
  document.querySelectorAll(".source-filter[data-source]").forEach((filter) => {
    filter.classList.toggle("active", filter === button);
  });
  refreshFilteredResults();
});

elements.resultsList.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const record = activeResults.find((item) => item.id === button.dataset.recordId);
  if (!record) return;
  if (button.dataset.action === "cite") {
    try {
      await copyRecordCitation(record);
      button.textContent = "Citation copied";
      setTimeout(() => { button.textContent = "Copy citation"; }, 1400);
    } catch {
      button.textContent = "Copy unavailable";
    }
  }
  if (button.dataset.action === "collect") {
    if (collectedRecords.has(record.id)) collectedRecords.delete(record.id);
    else collectedRecords.set(record.id, record);
    updateWorkspace();
    button.textContent = collectedRecords.has(record.id) ? "Collected" : "Add to workspace";
  }
});

elements.monitorHome.addEventListener("click", (event) => {
  const button = event.target.closest("[data-monitor-query]");
  if (button) runSearch(button.dataset.monitorQuery);
});

elements.workspaceDialog.addEventListener("click", (event) => {
  const button = event.target.closest("[data-workspace-action]");
  if (!button) return;
  const { workspaceAction: action, value } = button.dataset;
  if (action.startsWith("run-")) {
    if (action === "run-record") {
      const record = collectedRecords.get(value);
      if (record) window.open(record.url, "_blank", "noopener,noreferrer");
      return;
    }
    elements.workspaceDialog.close();
    runSearch(value);
    return;
  }
  if (action === "remove-record") collectedRecords.delete(value);
  if (action === "remove-query") {
    const index = savedQueries.findIndex((item) => item.query === value);
    if (index >= 0) savedQueries.splice(index, 1);
  }
  if (action === "remove-monitor") {
    const index = monitoredTopics.findIndex((item) => item.query === value);
    if (index >= 0) monitoredTopics.splice(index, 1);
  }
  updateWorkspace();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "/" && document.activeElement !== elements.input) {
    event.preventDefault();
    elements.input.focus();
  }
});

setMode("public");
updateWorkspace();
setClearButtonVisibility();