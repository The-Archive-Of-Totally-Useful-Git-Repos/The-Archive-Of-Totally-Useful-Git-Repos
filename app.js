const ARCHIVE_OWNER = "The-Archive-Of-Totally-Useful-Git-Repos";
const ARCHIVE_REPO = "The-Archive-Of-Totally-Useful-Git-Repos";
const REPOSITORY_API = `https://github.com/${ARCHIVE_OWNER}/${ARCHIVE_REPO}`;
const HEALTH_BRANCH_URL = `https://raw.githubusercontent.com/${ARCHIVE_OWNER}/${ARCHIVE_REPO}/health-status/health.json`;

const categoryFilters = document.querySelector("#category-filters");
const categorySections = document.querySelector("#category-sections");
const searchInput = document.querySelector("#archive-search");
const catalogStatus = document.querySelector("#catalog-status");
const emptyState = document.querySelector("#empty-state");
const requestDialog = document.querySelector("#request-dialog");
const requestForm = document.querySelector("#request-form");
const categorySelect = document.querySelector("#request-category");
const categoryField = document.querySelector("#category-field");
const requestUrl = document.querySelector("#request-url");
const requestReason = document.querySelector("#request-reason");
const reasonField = document.querySelector("#reason-field");
const reasonLabel = document.querySelector("#reason-label");
const dialogTitle = document.querySelector("#dialog-title");
const dialogIntro = document.querySelector("#dialog-intro");
const dialogEyebrow = document.querySelector("#dialog-eyebrow");
const requestSubmit = document.querySelector("#request-submit");

let categories = [];
let repositories = [];
let health = { repositories: {} };
let activeFilter = "all";

const svgIcon = (pathMarkup, viewBox = "0 0 24 24") => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = pathMarkup;
  return svg;
};

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function findHealthRecord(repo) {
  const records = health?.repositories ?? {};
  const key = Object.keys(records).find((slug) => slug.toLowerCase() === repo.slug.toLowerCase());
  return key ? records[key] : null;
}

function makeStatus(repo) {
  const record = findHealthRecord(repo);
  if (record?.state === "unavailable") {
    return {
      label: "Unavailable publicly",
      detail: record.checkedAt ? `Not public · checked ${formatDate(record.checkedAt)}` : "Not publicly available",
      className: "is-unavailable",
      unavailable: true,
    };
  }
  if (record?.state === "public") {
    return {
      label: "Available publicly",
      detail: record.checkedAt ? `Public · checked ${formatDate(record.checkedAt)}` : "Public repository",
      className: "",
      unavailable: false,
    };
  }
  return {
    label: "Check pending",
    detail: "Awaiting the next daily check",
    className: "is-pending",
    unavailable: false,
  };
}

function makeRepositoryCard(repo, category, ordinal) {
  const status = makeStatus(repo);
  const card = makeElement("article", `repository-card${status.unavailable ? " is-unavailable" : ""}`);
  const searchText = `${repo.slug} ${repo.description} ${category.label}`.toLowerCase();
  card.dataset.category = category.id;
  card.dataset.search = searchText;

  const top = makeElement("div", "repo-card-top");
  top.append(makeElement("span", "repo-index", `REPO / ${String(ordinal).padStart(2, "0")}`));
  const statusPill = makeElement("span", `status-pill ${status.className}`.trim());
  statusPill.setAttribute("aria-label", `Repository status: ${status.label}`);
  statusPill.append(makeElement("span", "status-dot"), makeElement("span", "", status.label));
  top.append(statusPill);

  const title = makeElement("h4", "repo-card-title");
  const link = makeElement("a", "repository-link", repo.slug);
  link.href = repo.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.setAttribute("aria-label", `Open ${repo.slug} on GitHub`);
  link.append(svgIcon('<path d="M14 4h6v6"></path><path d="m20 4-9 9"></path><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"></path>'));
  title.append(link);

  const description = makeElement("p", "repo-description", repo.description);
  const footer = makeElement("div", "repo-card-footer");
  footer.append(makeElement("span", "repo-health-detail", status.detail));
  const remove = makeElement("button", "remove-button");
  remove.type = "button";
  remove.setAttribute("aria-label", `Suggest removing ${repo.slug} from the archive`);
  remove.append(
    svgIcon('<path d="M4 7h16"></path><path d="m10 11 0 6"></path><path d="m14 11 0 6"></path><path d="M5 7l1 13h12l1-13"></path><path d="M9 7V4h6v3"></path>'),
    makeElement("span", "", "Suggest removal"),
  );
  remove.addEventListener("click", () => openRequestDialog("remove", repo));
  footer.append(remove);

  card.append(top, title, description, footer);
  return card;
}

function makeFilter(label, id, count) {
  const button = makeElement("button", `filter-chip${id === activeFilter ? " is-active" : ""}`);
  button.type = "button";
  button.dataset.filter = id;
  button.setAttribute("aria-pressed", String(id === activeFilter));
  button.append(document.createTextNode(label), makeElement("span", "", String(count)));
  button.addEventListener("click", () => {
    activeFilter = id;
    updateFilterButtons();
    applyFilters();
  });
  return button;
}

function updateFilterButtons() {
  for (const button of categoryFilters.querySelectorAll(".filter-chip")) {
    const active = button.dataset.filter === activeFilter;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  }
}

function buildCatalog() {
  const selectedCategory = categorySelect.value;
  const placeholder = makeElement("option", "", "Select one of the five shelves");
  placeholder.value = "";
  placeholder.disabled = true;
  placeholder.selected = !selectedCategory;
  categorySelect.replaceChildren(placeholder);

  const categoryCounts = new Map(categories.map((category) => [category.id, 0]));
  for (const repo of repositories) {
    if (categoryCounts.has(repo.category)) categoryCounts.set(repo.category, categoryCounts.get(repo.category) + 1);
  }

  const heroCategoryList = document.querySelector("#hero-category-list");
  if (heroCategoryList) {
    heroCategoryList.replaceChildren();
    for (const category of categories) {
      const row = makeElement("li", "hero-category-row");
      row.dataset.category = category.id;
      row.append(
        makeElement("span", "hero-category-number", category.index),
        makeElement("span", "hero-category-label", category.label),
        makeElement("span", "hero-category-count", String(categoryCounts.get(category.id) ?? 0).padStart(2, "0")),
      );
      heroCategoryList.append(row);
    }
  }

  categoryFilters.replaceChildren(makeFilter("All", "all", repositories.length));
  for (const category of categories) {
    categorySelect.append(makeElement("option", "", category.label));
    categorySelect.lastElementChild.value = category.id;
    categoryFilters.append(makeFilter(category.label, category.id, categoryCounts.get(category.id) ?? 0));
  }
  if (categories.some((category) => category.id === selectedCategory)) categorySelect.value = selectedCategory;

  categorySections.replaceChildren();
  let ordinal = 0;
  for (const category of categories) {
    const section = makeElement("section", "category-section");
    section.dataset.category = category.id;
    section.setAttribute("aria-labelledby", `category-heading-${category.id}`);

    const heading = makeElement("div", "category-heading");
    const index = makeElement("span", "category-index", category.index);
    index.setAttribute("aria-hidden", "true");
    const titleWrap = makeElement("div", "category-title-wrap");
    const title = makeElement("h3", "category-title", category.label);
    title.id = `category-heading-${category.id}`;
    const description = makeElement("p", "category-description", category.description);
    titleWrap.append(title, description);
    const total = makeElement("span", "category-total", `${categoryCounts.get(category.id) ?? 0} repos`);
    heading.append(index, titleWrap, total);

    const grid = makeElement("div", "repository-grid");
    const categoryRepos = repositories.filter((repo) => repo.category === category.id);
    if (categoryRepos.length === 0) {
      grid.append(makeElement("p", "empty-category", "Nothing here yet — suggest the first one."));
    } else {
      for (const repo of categoryRepos) {
        ordinal += 1;
        grid.append(makeRepositoryCard(repo, category, ordinal));
      }
    }
    section.append(heading, grid);
    categorySections.append(section);
  }
  document.querySelector("#hero-repo-count").textContent = String(repositories.length).padStart(2, "0");
  document.querySelector("#hero-category-count").textContent = String(categories.length).padStart(2, "0");
  document.querySelector("#collection-count").textContent = String(repositories.length).padStart(2, "0");
  document.querySelector("#archive-intro-count").textContent = String(repositories.length);
  applyFilters();
}

function applyFilters() {
  const query = searchInput.value.trim().toLowerCase();
  let visibleCount = 0;
  for (const section of categorySections.querySelectorAll(".category-section")) {
    const categoryMatches = activeFilter === "all" || section.dataset.category === activeFilter;
    let sectionCount = 0;
    for (const card of section.querySelectorAll(".repository-card")) {
      const matches = categoryMatches && (!query || card.dataset.search.includes(query));
      card.hidden = !matches;
      if (matches) {
        sectionCount += 1;
        visibleCount += 1;
      }
    }
    section.hidden = !categoryMatches || (query.length > 0 && sectionCount === 0);
  }
  emptyState.hidden = visibleCount > 0;
  document.querySelector("#collection-count").textContent = String(visibleCount).padStart(2, "0");
}

function updateHealthNote() {
  const date = health?.updatedAt ? formatDate(health.updatedAt) : "";
  document.querySelector("#health-date").textContent = date ? `· LAST SNAPSHOT ${date.toUpperCase()}` : "· FIRST CHECK PENDING";
  const lastCheck = date ? `Health snapshot ${date}. ` : "First health check pending. ";
  catalogStatus.replaceChildren();
  catalogStatus.append(makeElement("span", "status-pulse"));
  catalogStatus.append(document.createTextNode(`${repositories.length} repositories · ${categories.length} shelves · auto-refreshes every 5 min · ${lastCheck}Public metadata only.`));
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, { cache: "no-store", ...options });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

async function loadHealth() {
  try {
    const remote = await fetchJson(HEALTH_BRANCH_URL, { signal: AbortSignal.timeout(2500) });
    if (remote && typeof remote.repositories === "object") return remote;
  } catch {
    // The status branch is created by the first scheduled check. Use the bundled
    // snapshot for local previews and until that first check has run.
  }
  try {
    return await fetchJson(new URL("./data/health.json", import.meta.url));
  } catch {
    return { repositories: {} };
  }
}

function parseRepositoryUrl(value) {
  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error("Enter a full GitHub repository URL, such as https://github.com/owner/repo.");
  }
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "github.com" || parsed.port || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Use a plain https://github.com/owner/repo URL.");
  }
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length !== 2) throw new Error("Use the repository's main page, not a file, issue, or subfolder link.");
  const owner = parts[0];
  let name = parts[1].replace(/\.git$/i, "");
  const ownerPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
  const repoPattern = /^[A-Za-z0-9_.-]{1,100}$/;
  if (!ownerPattern.test(owner) || !repoPattern.test(name) || name === "." || name === "..") {
    throw new Error("That doesn't look like a valid GitHub owner/repository path.");
  }
  return {
    slug: `${owner}/${name}`,
    url: `https://github.com/${owner}/${name}`,
  };
}

function updateReasonLabel(mode) {
  reasonLabel.replaceChildren(document.createTextNode(mode === "remove" ? "Why should it be removed? " : "Why is it worth keeping? "));
  const suffix = makeElement("span", "optional-label", mode === "remove" ? "REQUIRED" : "OPTIONAL");
  reasonLabel.append(suffix);
}

function openRequestDialog(mode, repo = null) {
  requestForm.reset();
  requestDialog.dataset.mode = mode;
  const removing = mode === "remove";
  categoryField.hidden = removing;
  categorySelect.required = !removing;
  requestUrl.readOnly = removing;
  requestUrl.value = removing ? repo.url : "";
  requestReason.required = removing;
  requestReason.placeholder = removing ? "Tell us what changed or why it no longer fits." : "A sentence is plenty.";
  requestReason.value = "";
  updateReasonLabel(mode);

  if (removing) {
    dialogEyebrow.lastChild.textContent = " REMOVAL REQUEST";
    dialogTitle.textContent = "Suggest a removal.";
    dialogIntro.textContent = `We'll prepare a request to remove ${repo.slug}. After you submit it on GitHub, Actions opens a pull request for organization members to review.`;
    requestSubmit.innerHTML = "Continue to GitHub <span aria-hidden=\"true\">↗</span>";
  } else {
    dialogEyebrow.lastChild.textContent = " COMMUNITY REQUEST";
    dialogTitle.textContent = "Add a good one.";
    dialogIntro.textContent = "Choose a shelf and share the repository URL. We'll prepare a GitHub request; after you submit it, Actions opens a pull request for organization members to review.";
    requestSubmit.innerHTML = "Continue to GitHub <span aria-hidden=\"true\">↗</span>";
  }
  requestDialog.showModal();
  if (removing) requestReason.focus();
  else categorySelect.focus();
}

function closeRequestDialog() {
  if (requestDialog.open) requestDialog.close();
}

function createIssueLink(mode, repo, category, reason) {
  const isRemoval = mode === "remove";
  const title = isRemoval ? `Remove repository: ${repo.slug}` : `Add repository: ${repo.slug}`;
  const reasonText = reason.trim() || "_No response_";
  const body = isRemoval
    ? `### GitHub repository URL\n\n${repo.url}\n\n### Why should it be removed?\n\n${reasonText}\n`
    : `### Category\n\n${category.label}\n\n### GitHub repository URL\n\n${repo.url}\n\n### Why it belongs\n\n${reasonText}\n`;
  const issueUrl = new URL(`${REPOSITORY_API}/issues/new`);
  issueUrl.searchParams.set("title", title);
  issueUrl.searchParams.set("body", body);
  return issueUrl.toString();
}

for (const button of document.querySelectorAll("[data-open-add]")) {
  button.addEventListener("click", () => openRequestDialog("add"));
}
for (const button of document.querySelectorAll("[data-close-dialog]")) {
  button.addEventListener("click", closeRequestDialog);
}
requestDialog.addEventListener("click", (event) => {
  if (event.target === requestDialog) closeRequestDialog();
});
requestForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const mode = requestDialog.dataset.mode;
  let repo;
  try {
    repo = parseRepositoryUrl(requestUrl.value);
    requestUrl.setCustomValidity("");
  } catch (error) {
    requestUrl.setCustomValidity(error.message);
    requestUrl.reportValidity();
    requestUrl.focus();
    return;
  }
  const category = categories.find((candidate) => candidate.id === categorySelect.value);
  if (mode === "add" && !category) {
    categorySelect.setCustomValidity("Choose one of the five archive categories.");
    categorySelect.reportValidity();
    return;
  }
  categorySelect.setCustomValidity("");
  const issueLink = createIssueLink(mode, repo, category, requestReason.value);
  window.location.assign(issueLink);
});

searchInput.addEventListener("input", applyFilters);
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey && !requestDialog.open) {
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
    event.preventDefault();
    searchInput.focus();
  }
});

async function start() {
  try {
    const [categoryData, repoData, healthData] = await Promise.all([
      fetchJson(new URL("./data/categories.json", import.meta.url)),
      fetchJson(new URL("./data/repositories.json", import.meta.url)),
      loadHealth(),
    ]);
    categories = Array.isArray(categoryData.categories) ? categoryData.categories : [];
    repositories = Array.isArray(repoData) ? repoData : [];
    health = healthData && typeof healthData === "object" ? healthData : { repositories: {} };
    buildCatalog();
    updateHealthNote();
  } catch (error) {
    catalogStatus.replaceChildren();
    catalogStatus.append(makeElement("span", "status-pulse is-error"));
    catalogStatus.append(document.createTextNode("The archive couldn't load. Please refresh the page and try again."));
    console.error("Unable to load the archive:", error);
  }
}

async function refreshArchiveData() {
  if (document.visibilityState !== "visible") return;
  try {
    const [categoryData, repoData, healthData] = await Promise.all([
      fetchJson(new URL("./data/categories.json", import.meta.url)),
      fetchJson(new URL("./data/repositories.json", import.meta.url)),
      loadHealth(),
    ]);
    const nextCategories = Array.isArray(categoryData.categories) ? categoryData.categories : categories;
    const nextRepositories = Array.isArray(repoData) ? repoData : repositories;
    const nextHealth = healthData && typeof healthData === "object" ? healthData : health;
    const catalogueChanged = JSON.stringify(nextCategories) !== JSON.stringify(categories)
      || JSON.stringify(nextRepositories) !== JSON.stringify(repositories);
    const healthChanged = JSON.stringify(nextHealth) !== JSON.stringify(health);

    if (catalogueChanged || healthChanged) {
      categories = nextCategories;
      repositories = nextRepositories;
      health = nextHealth;
      buildCatalog();
      updateHealthNote();
    }
  } catch (error) {
    // Keep the last good catalogue visible; the next interval will try again.
    console.warn("The archive refresh was skipped:", error);
  }
}

start();
window.setInterval(refreshArchiveData, 5 * 60 * 1000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshArchiveData();
});
