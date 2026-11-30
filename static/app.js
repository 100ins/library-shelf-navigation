/* KDU Library · search, floor navigation and shelf position guide */
(() => {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));
  const elements = {
    form: $("#searchForm"), input: $("#searchInput"), clear: $("#clearSearch"),
    results: $("#results"), count: $("#resultsCount"), summary: $("#resultsSummary"),
    selection: $("#selectionMeta"), map: $("#mapArea"), trail: $("#locationTrail"),
    shelfPanel: $("#shelfPanel"), shelfArea: $("#shelfArea"), shelfTitle: $("#shelfTitle"),
    sideTabs: $("#sideTabs"), reset: $("#resetView"), announcement: $("#statusAnnouncement"),
    error: $("#searchError"), workspace: $("#searchWorkspace"), main: $("#mainContent"),
    demoToggle: $("#demoToggle"), demoState: $("#demoToggleState"),
    guide: $("#guide"), demoNotice: $("#demoNotice"),
  };

  const shelves = [
    { id: "A01", x: 40, y: 50 }, { id: "A02", x: 160, y: 50 },
    { id: "A03", x: 280, y: 50 }, { id: "A04", x: 400, y: 50 },
    { id: "B01", x: 40, y: 275 }, { id: "B02", x: 160, y: 275 },
    { id: "B03", x: 280, y: 275 }, { id: "B04", x: 400, y: 275 },
    { id: "B05", x: 520, y: 275 }, { id: "B06", x: 640, y: 275 },
  ].map((shelf) => ({ ...shelf, width: 80, height: 175 }));
  const shelfIds = new Set(shelves.map((shelf) => shelf.id));
  const spineColors = ["#8c9eaf", "#c7b594", "#a2b5ad", "#647a93", "#d4c6ad", "#b2bcc8", "#8a9c94", "#c3ad99"];

  let initialBooks = [];
  try {
    const data = JSON.parse($("#initialBooks")?.textContent || "[]");
    if (Array.isArray(data)) initialBooks = data.filter(isBook);
  } catch (_) {
    // The /books endpoint also supports pages with no embedded initial data.
  }

  const state = {
    books: [], filter: "all", query: "", selected: null, demoMode: false, hasSearched: false,
    viewingShelf: null, side: "left", browsing: false, requestId: 0, controller: null,
  };

  function isBook(book) {
    return book && typeof book === "object" && !Array.isArray(book) && book.id !== undefined;
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function hasLocation(book) {
    return Boolean(book && book.loan_status === "available" && book.placement_status === "placed"
      && shelfIds.has(book.shelf) && ["left", "right"].includes(book.side)
      && Number.isInteger(book.shelf_row) && book.shelf_row >= 1 && book.shelf_row <= 4
      && Number.isInteger(book.book_position) && book.book_position >= 1 && book.book_position <= 20);
  }

  function status(book) {
    if (book.loan_status === "borrowed") return { className: "borrowed", label: "대출 중" };
    if (book.placement_status === "unplaced") return { className: "unplaced", label: "배치 대기" };
    if (book.placement_status === "checking" || !hasLocation(book)) return { className: "checking", label: "위치 확인 중" };
    return { className: "available", label: "대출 가능" };
  }

  function statusPill(book) {
    const info = status(book);
    return `<span class="status-pill ${info.className}"><span class="status-dot" aria-hidden="true"></span>${info.label}</span>`;
  }

  function matchesFilter(book, filter = state.filter) {
    if (filter === "placed") return hasLocation(book);
    if (filter === "borrowed") return book.loan_status === "borrowed";
    if (filter === "unplaced") return book.placement_status === "unplaced";
    if (filter === "checking") return book.placement_status === "checking";
    return true;
  }

  function filteredBooks() {
    return state.books.filter((book) => matchesFilter(book));
  }

  function coverClass(book) {
    const number = Number(book.id);
    return `cover-${Number.isFinite(number) ? Math.abs(Math.trunc(number) - 1) % 5 : 0}`;
  }

  function sideLabel(side) {
    return side === "left" ? "A면" : "B면";
  }

  function faceCode(side) {
    return side === "left" ? "A" : "B";
  }

  function announce(message) {
    if (elements.announcement) elements.announcement.textContent = message;
  }

  // The embedded examples stay cached until the visitor searches or enables the demo.
  function renderWorkspace() {
    const visible = state.demoMode || state.hasSearched || state.browsing;
    if (elements.workspace) {
      elements.workspace.hidden = !visible;
      elements.workspace.classList.toggle("is-browsing", state.browsing && !state.hasSearched && !state.demoMode);
    }
    elements.main?.classList.toggle("is-search-idle", !visible);
    if (elements.guide) elements.guide.hidden = !visible;
    if (elements.demoNotice) elements.demoNotice.hidden = !visible;
  }

  function cancelPendingSearch() {
    state.requestId += 1;
    state.controller?.abort();
    state.controller = null;
    elements.form?.setAttribute("aria-busy", "false");
    elements.form?.classList.remove("is-loading");
  }

  function resetToIdle() {
    cancelPendingSearch();
    state.books = [];
    state.query = "";
    state.filter = "all";
    state.selected = null;
    state.viewingShelf = null;
    state.side = "left";
    state.browsing = false;
    state.hasSearched = false;
    clearSearchError();
    for (const element of [elements.results, elements.selection, elements.map, elements.trail, elements.shelfArea]) {
      if (element) element.innerHTML = "";
    }
    if (elements.count) elements.count.textContent = "0";
    if (elements.summary) elements.summary.textContent = "";
    if (elements.shelfPanel) elements.shelfPanel.hidden = true;
    if (elements.reset) elements.reset.hidden = true;
    $$('[data-filter]').forEach((button) => {
      const active = button.dataset.filter === "all";
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    renderWorkspace();
  }

  function setDemoMode(enabled, shouldAnnounce = true) {
    state.demoMode = Boolean(enabled);
    if (elements.input) elements.input.value = "";
    updateClearButton();
    resetToIdle();
    elements.demoToggle?.setAttribute("aria-checked", String(state.demoMode));
    if (elements.demoState) elements.demoState.textContent = state.demoMode ? "ON" : "OFF";
    if (state.demoMode) {
      state.books = initialBooks;
      chooseBook(initialBooks.find((book) => Number(book.id) === 1) || initialBooks[0] || null, false);
    }
    if (shouldAnnounce) announce(state.demoMode
      ? `발표용 데모를 켰습니다. 예시 도서 ${initialBooks.length}권과 서가 위치를 확인할 수 있습니다.`
      : "발표용 데모를 껐습니다. 검색어를 입력해 도서를 찾아보세요.");
  }

  function renderResults() {
    const books = filteredBooks();
    if (elements.count) elements.count.textContent = String(books.length);
    if (elements.summary) elements.summary.textContent = state.query ? `‘${state.query}’ 검색 결과` : "소장 도서 전체";
    $$('[data-filter]').forEach((button) => {
      const active = button.dataset.filter === state.filter;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      if (button.getAttribute("role") === "tab") button.setAttribute("aria-selected", String(active));
    });
    $$('[data-filter-count]').forEach((counter) => {
      counter.textContent = String(state.books.filter((book) => matchesFilter(book, counter.dataset.filterCount)).length);
    });
    if (!elements.results) return;
    if (!books.length) {
      elements.results.innerHTML = `<div class="empty-results"><span class="empty-symbol" aria-hidden="true">⌕</span><h3>검색 결과가 없습니다</h3><p>다른 도서명이나 저자, 청구기호로 검색해 보세요.</p><button type="button" class="text-button" data-reset-search>${state.demoMode ? "전체 예시 도서 보기" : "다시 검색하기"} <span aria-hidden="true">↗</span></button></div>`;
      return;
    }
    elements.results.innerHTML = books.map((book) => {
      const selected = state.selected && String(state.selected.id) === String(book.id);
      const location = hasLocation(book) ? `${book.floor}F · ${book.shelf} ${sideLabel(book.side)}` : "위치 안내 대기";
      return `<button type="button" class="result-card${selected ? " selected" : ""}" data-book-id="${escapeHtml(book.id)}" aria-pressed="${Boolean(selected)}" aria-label="${escapeHtml(book.title)}, ${status(book).label}, 위치 안내 보기">
        <span class="book-cover ${coverClass(book)}" aria-hidden="true"><span class="cover-brand">KDU</span><span class="cover-rule"></span><span class="cover-title">${escapeHtml(book.title)}</span><span class="cover-category">COMPUTER<br>SCIENCE</span></span>
        <span class="card-content"><span class="book-title">${escapeHtml(book.title)}</span><span class="book-author">${escapeHtml(book.author)} <span class="author-suffix">지음</span></span><span class="call-number">${escapeHtml(book.call_number)}</span><span class="result-bottom">${statusPill(book)}<span class="location-mini">${escapeHtml(location)}<span class="card-arrow" aria-hidden="true">↗</span></span></span></span>
      </button>`;
    }).join("");
  }

  function chooseBook(book, shouldAnnounce = true) {
    state.selected = book || null;
    state.browsing = false;
    state.viewingShelf = hasLocation(book) ? book.shelf : null;
    state.side = hasLocation(book) ? book.side : "left";
    renderResults();
    renderSelection();
    renderMap();
    renderShelf();
    renderWorkspace();
    if (book && shouldAnnounce) {
      announce(hasLocation(book)
        ? `${book.title}. ${book.floor}층 ${book.shelf} 서가, ${sideLabel(book.side)}, ${book.shelf_row}단 ${book.book_position}번째입니다.`
        : `${book.title}. ${status(book).label}.`);
    }
  }

  function renderSelection() {
    const book = state.selected;
    if (!elements.selection) return;
    if (!book) {
      elements.selection.innerHTML = `<div class="selection-empty"><p class="eyebrow">BOOK LOCATION</p><h3>찾으시는 도서를 선택해 주세요</h3><p>검색 결과에서 도서를 선택하면 서가 위치를 안내합니다.</p></div>`;
      return;
    }
    elements.selection.innerHTML = `<div class="selected-book"><div class="selected-cover book-cover ${coverClass(book)}" aria-hidden="true"><span class="cover-brand">KDU</span><span class="cover-rule"></span><span class="cover-title">${escapeHtml(book.title)}</span><span class="cover-category">COMPUTER<br>SCIENCE</span></div><div class="selected-book-info"><p class="eyebrow">SELECTED BOOK</p><h3 class="selected-title">${escapeHtml(book.title)}</h3><p class="selected-author">${escapeHtml(book.author)} 지음</p><p class="meta-line"><span>청구기호</span><strong>${escapeHtml(book.call_number)}</strong></p>${statusPill(book)}</div></div>`;
  }

  function noticeMarkup(book) {
    let heading = "도서를 선택하면 위치가 표시됩니다";
    let text = "검색 결과에서 찾으시는 도서를 선택해 주세요. 서가 번호부터 책의 자리까지 안내해 드립니다.";
    let icon = "⌕";
    if (book?.loan_status === "borrowed") {
      heading = "현재 대출 중인 도서입니다";
      text = "지금은 서가에 없는 도서입니다. 도서가 반납되고 서가에 배치되면 위치를 안내해 드립니다.";
      icon = "↗";
    } else if (book?.placement_status === "unplaced") {
      heading = "서가에 배치할 준비를 하고 있어요";
      text = "대출 가능한 도서지만 아직 서가에 배치되지 않았습니다. 이용을 원하시면 도서관 안내데스크에 문의해 주세요.";
      icon = "▤";
    } else if (book) {
      heading = "정확한 서가 위치를 확인하고 있어요";
      text = "도서 정보는 확인되었지만 서가 위치를 안내할 수 없습니다. 도서관 안내데스크에 문의해 주세요.";
      icon = "⌕";
    }
    return `<div class="notice-state"><span class="notice-icon" aria-hidden="true">${icon}</span><h3>${heading}</h3><p>${text}</p></div>`;
  }

  function renderTrail() {
    if (!elements.trail) return;
    const book = state.selected;
    if (hasLocation(book)) {
      elements.trail.innerHTML = `<span class="trail-floor">${escapeHtml(book.floor)}F</span><span class="trail-chevron" aria-hidden="true">›</span><strong>${escapeHtml(book.shelf)} 서가</strong><span class="trail-chevron" aria-hidden="true">›</span><span>${sideLabel(book.side)}</span><span class="trail-chevron" aria-hidden="true">›</span><strong class="trail-target">${book.shelf_row}단 · ${book.book_position}번째</strong>`;
    } else if (state.browsing) {
      elements.trail.innerHTML = '<span class="trail-floor">2F</span><span class="trail-chevron" aria-hidden="true">›</span><span>서가 둘러보기</span>';
    } else {
      elements.trail.innerHTML = `<span class="trail-floor">2F</span><span class="trail-chevron" aria-hidden="true">›</span><span>${book ? status(book).label : "도서 위치 안내"}</span>`;
    }
  }

  function renderMap() {
    renderTrail();
    const book = state.selected;
    const valid = hasLocation(book);
    if (elements.reset) elements.reset.hidden = !valid;
    if (!elements.map) return;
    if (!valid && !state.browsing) {
      elements.map.innerHTML = noticeMarkup(book);
      return;
    }
    const target = valid ? shelves.find((shelf) => shelf.id === book.shelf) : null;
    const aisleX = target ? (book.side === "left" ? target.x - 25 : target.x + target.width + 25) : null;
    const targetY = target ? target.y + target.height / 2 : null;
    const approachArrow = target ? `<path class="approach-direction" d="M ${aisleX + (book.side === "left" ? 12 : -12)} ${targetY} H ${book.side === "left" ? target.x - 3 : target.x + target.width + 3}" fill="none" stroke="#005e9d" stroke-width="2.5" marker-end="url(#faceApproachArrow)"/>` : "";
    const route = target ? `<path class="route-halo" d="M 920 250 H ${aisleX} V ${targetY}" fill="none" stroke="white" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/><path class="route-line" d="M 920 250 H ${aisleX} V ${targetY}" fill="none" stroke="#0072bc" stroke-width="5" stroke-dasharray="9 9" stroke-linecap="round" stroke-linejoin="round"/><circle class="route-destination-ring" cx="${aisleX}" cy="${targetY}" r="13" fill="white" stroke="#0072bc" stroke-width="3"/><circle class="route-destination" cx="${aisleX}" cy="${targetY}" r="5" fill="#0072bc"/>` : "";
    const rackMarkup = shelves.map((shelf) => {
      const isTarget = target?.id === shelf.id;
      const isViewing = state.viewingShelf === shelf.id;
      const fill = isTarget ? "#0072bc" : "#e8edf2";
      const stroke = isTarget ? "#005e9d" : "#c9d3dd";
      const text = isTarget ? "#ffffff" : "#53657a";
      const faces = ["left", "right"].map((side) => {
        const isDestination = isTarget && book.side === side;
        const isViewingFace = isViewing && state.side === side;
        const x = shelf.x + (side === "left" ? 5 : 47);
        const code = faceCode(side);
        const faceFill = isDestination ? "#f1b94e" : (isViewingFace ? "#ffffff" : (isTarget ? "#2d91ce" : "#f7f9fc"));
        const faceText = isDestination ? "#624415" : (isTarget && !isViewingFace ? "#ffffff" : "#53728e");
        return `<g class="shelf-face${isDestination ? " destination-face" : ""}${isViewingFace ? " viewing-face" : ""}" role="button" tabindex="0" data-shelf="${shelf.id}" data-face="${side}"${isDestination ? ` data-destination-face="${shelf.id}-${code}"` : ""} aria-label="${shelf.id} 서가 ${code}면 보기${isDestination ? ", 선택한 도서가 있는 면" : ""}" aria-pressed="${isViewingFace}"><title>${shelf.id}-${code}면 · 지도 ${side === "left" ? "왼쪽" : "오른쪽"} 통로</title><rect class="face-hit-area" x="${shelf.x + (side === "left" ? 0 : 40)}" y="${shelf.y}" width="40" height="175" fill="transparent" rx="6"/><rect x="${x}" y="${shelf.y + 17}" width="28" height="28" rx="5" fill="${faceFill}" stroke="${isViewingFace && !isDestination ? "#0072bc" : "none"}" stroke-width="2"/><text x="${x + 14}" y="${shelf.y + 37}" text-anchor="middle" font-size="17" font-weight="800" fill="${faceText}">${code}</text></g>`;
      }).join("");
      return `<g class="map-rack"><g class="map-shelf${isTarget ? " target" : ""}${isViewing ? " viewing" : ""}" role="button" tabindex="-1" data-shelf="${shelf.id}" aria-label="${shelf.id} 서가 보기${isTarget ? ", 선택한 도서의 서가" : ""}" aria-pressed="${isViewing}"><title>${shelf.id} 서가 보기</title><rect class="rack-outline" x="${shelf.x}" y="${shelf.y}" width="${shelf.width}" height="${shelf.height}" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="2"/><path d="M ${shelf.x + 40} ${shelf.y + 12} V ${shelf.y + 163}" stroke="${isTarget ? "#ffffff" : "#c0cbd7"}" stroke-opacity="${isTarget ? ".22" : ".7"}" stroke-width="2"/><rect x="${shelf.x + 10}" y="${shelf.y + 69}" width="60" height="38" rx="4" fill="${fill}"/><text class="shelf-label" x="${shelf.x + 40}" y="${shelf.y + 94}" text-anchor="middle" font-size="20" font-weight="700" fill="${text}">${shelf.id}</text></g>${faces}</g>`;
    }).join("");
    const approachInstruction = target
      ? `<div class="map-face-instruction"><span class="face-sign destination-sign" aria-hidden="true">${faceCode(book.side)}</span><div><strong>${book.shelf} · ${sideLabel(book.side)}으로 접근하세요</strong><p>지도의 ${faceCode(book.side)} 표시가 있는 통로에서 서가를 정면으로 바라보세요.</p></div></div>`
      : `<div class="map-face-instruction browse-face-instruction"><strong>A/B 면 표시를 선택해 상세 모습을 확인하세요.</strong><p>면 이름은 지도의 방향을 기준으로 고정됩니다.</p></div>`;
    elements.map.innerHTML = `<div class="library-map"><svg class="floor-map library-map-svg" width="100%" viewBox="0 0 1000 500" xmlns="http://www.w3.org/2000/svg" role="group" aria-label="2층 도서관 서가 배치도. 서가를 선택하면 상세 배열을 볼 수 있습니다."><title>2층 도서관 서가 배치도</title><defs><marker id="faceApproachArrow" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M 0 0 L 9 4.5 L 0 9 Z" fill="#005e9d"/></marker><pattern id="floorGrid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M 25 0 H 0 V 25" fill="none" stroke="#e5eaf0" stroke-width=".65"/></pattern><pattern id="wallHatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="10" stroke="#d7dfe7" stroke-width="3"/></pattern></defs><rect x="1" y="1" width="998" height="498" rx="12" fill="#f7f9fb" stroke="#e1e7ef"/><rect x="1" y="1" width="998" height="498" rx="12" fill="url(#floorGrid)"/><text class="map-zone-label" x="40" y="30" font-size="13" letter-spacing="2" font-weight="700" fill="#8b9aae">A ZONE</text><text class="map-zone-label" x="40" y="483" font-size="13" letter-spacing="2" font-weight="700" fill="#8b9aae">B ZONE</text><rect x="760" y="325" width="239" height="125" rx="5" fill="#edf1f5" stroke="#dce3eb"/><rect x="760" y="325" width="239" height="125" rx="5" fill="url(#wallHatch)"/><text x="880" y="393" text-anchor="middle" font-size="15" fill="#8b97a5">벽 구조물</text><rect x="920" y="175" width="79" height="125" rx="4" fill="#e8f3fa" stroke="#abd0e8" stroke-width="2" stroke-dasharray="6 5"/><text x="960" y="214" text-anchor="middle" font-size="15" font-weight="700" fill="#2876a9">출입구</text><text x="700" y="113" text-anchor="middle" font-size="16" fill="#a0adbc">열람 · 휴게 공간</text><text x="700" y="137" text-anchor="middle" font-size="11" letter-spacing="2" fill="#b0bbc8">READING LOUNGE</text>${route}${rackMarkup}${approachArrow}<g class="current-position"><circle cx="920" cy="250" r="16" fill="#0072bc" stroke="white" stroke-width="4"/><circle cx="920" cy="250" r="4" fill="white"/><rect x="816" y="264" width="94" height="28" rx="14" fill="white" stroke="#dbe3ef"/><text x="863" y="283" text-anchor="middle" font-size="13" font-weight="700" fill="#0072bc">현재 위치</text></g></svg></div>${approachInstruction}`;
  }

  function renderShelf() {
    const book = state.selected;
    const valid = hasLocation(book);
    const visible = Boolean(state.viewingShelf && (valid || state.browsing));
    if (elements.shelfPanel) elements.shelfPanel.hidden = !visible;
    if (!visible || !elements.shelfArea) return;
    if (elements.shelfTitle) elements.shelfTitle.textContent = `${state.viewingShelf} 서가 · ${sideLabel(state.side)}`;
    $$('[data-side]').forEach((button) => {
      const selected = button.dataset.side === state.side;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-selected", String(selected));
      button.setAttribute("aria-pressed", String(selected));
      if (button.getAttribute("role") === "tab") button.tabIndex = selected ? 0 : -1;
    });
    const correctShelf = valid && state.viewingShelf === book.shelf;
    const showTarget = correctShelf && state.side === book.side;
    let caption = "서가를 자유롭게 둘러보고 있습니다. 도서 배열은 위치 안내를 위한 예시입니다.";
    if (showTarget) caption = `${state.viewingShelf}-${faceCode(state.side)}면을 정면으로 보고, 위에서 ${book.shelf_row}번째 단의 왼쪽에서 ${book.book_position}번째 책을 찾아주세요.`;
    else if (correctShelf) caption = `찾으시는 도서는 반대쪽 ${book.shelf}-${faceCode(book.side)}면에 있습니다. ‘${sideLabel(book.side)}’을 선택해 주세요.`;
    else if (valid) caption = `현재 ${state.viewingShelf}-${faceCode(state.side)}면을 보고 있습니다. 찾으시는 도서는 ${book.shelf}-${faceCode(book.side)}면에 있습니다.`;
    let rows = "";
    for (let row = 1; row <= 4; row += 1) {
      const targetRow = showTarget && row === book.shelf_row;
      let spines = "";
      for (let position = 1; position <= 20; position += 1) {
        const targetSpine = targetRow && position === book.book_position;
        const color = targetSpine ? "#f1b94e" : spineColors[(row * 5 + position * 3) % spineColors.length];
        const height = 45 + ((row * 13 + position * 7) % 24);
        const markerEdge = position <= 2 ? "start" : position >= 19 ? "end" : "middle";
        spines += `<span class="book-spine${targetSpine ? " target-book" : ""}" style="--spine-color:${color};--spine-height:${height}px"${targetSpine ? ` data-marker-edge="${markerEdge}" role="img" aria-label="${escapeHtml(book.title)}, ${row}단 ${position}번째" title="${escapeHtml(book.title)} · ${row}단 ${position}번째"` : ' aria-hidden="true"'}>${targetSpine ? `<span class="target-book-marker" aria-hidden="true">찾는 책 · ${position}번째</span><span class="spine-number" aria-hidden="true">${position}</span>` : ""}</span>`;
      }
      rows += `<div class="shelf-row${targetRow ? " target-row" : ""}"><span class="row-label">${row}<span>단</span></span><div class="book-spines">${spines}</div>${targetRow ? '<span class="row-target-label">선택 도서</span>' : ""}</div>`;
    }
    elements.shelfArea.innerHTML = `<div class="shelf-face-context"><span class="face-sign" aria-hidden="true">${faceCode(state.side)}</span><div><strong>${state.viewingShelf}-${faceCode(state.side)}면을 정면으로 본 모습</strong><p>지도의 ${faceCode(state.side)} 표시가 있는 통로 쪽에서 바라보세요.</p></div></div><div class="shelf-grid${showTarget ? " has-target" : ""}" aria-label="${escapeHtml(state.viewingShelf)} 서가 ${sideLabel(state.side)}, 정면에서 본 모습, 위에서부터 1단에서 4단">${rows}</div><p class="shelf-caption${showTarget ? " has-target" : ""}">${showTarget ? '<span class="caption-dot" aria-hidden="true"></span>' : ""}${escapeHtml(caption)}</p>`;
  }

  function openShelf(shelfId, shouldScroll = false, requestedSide = null) {
    if (!shelfIds.has(shelfId)) return;
    state.viewingShelf = shelfId;
    state.side = ["left", "right"].includes(requestedSide) ? requestedSide
      : (hasLocation(state.selected) && shelfId === state.selected.shelf ? state.selected.side : "left");
    renderMap();
    renderShelf();
    announce(`${shelfId} 서가 ${sideLabel(state.side)}을 보고 있습니다.`);
    if (shouldScroll) elements.shelfPanel?.scrollIntoView({ behavior: scrollBehavior(), block: "nearest" });
  }

  function scrollBehavior() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  }

  function refreshSelection() {
    const books = filteredBooks();
    const current = books.find((book) => String(book.id) === String(state.selected?.id));
    chooseBook(current || books[0] || null, false);
  }

  async function search(query) {
    query = String(query || "").trim();
    if (!query) {
      resetSearch();
      return;
    }
    const requestId = ++state.requestId;
    state.controller?.abort();
    state.controller = new AbortController();
    elements.form?.setAttribute("aria-busy", "true");
    elements.form?.classList.add("is-loading");
    if (elements.summary) elements.summary.textContent = "도서를 검색하고 있습니다…";
    try {
      const response = await fetch(`/search?q=${encodeURIComponent(query)}`, {
        signal: state.controller.signal, headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error("Invalid book response");
      if (requestId !== state.requestId) return;
      state.books = data.filter(isBook);
      state.query = query;
      state.filter = "all";
      state.hasSearched = true;
      clearSearchError();
      refreshSelection();
      announce(`${query} 검색 결과 ${state.books.length}권입니다.`);
    } catch (error) {
      if (error.name === "AbortError" || requestId !== state.requestId) return;
      renderResults();
      if (elements.error) {
        const previousResults = state.books.length || state.query;
        elements.error.textContent = `‘${query}’ 검색 중 서버에 연결하지 못했습니다. ${previousResults ? "이전 검색 결과를 보여 드립니다. " : ""}잠시 후 다시 검색해 주세요.`;
        elements.error.hidden = false;
      }
      announce("검색 서버에 연결하지 못했습니다. 잠시 후 다시 검색해 주세요.");
    } finally {
      if (requestId === state.requestId) {
        elements.form?.setAttribute("aria-busy", "false");
        elements.form?.classList.remove("is-loading");
      }
    }
  }

  function clearSearchError() {
    if (!elements.error) return;
    elements.error.hidden = true;
    elements.error.textContent = "";
  }

  function updateClearButton() {
    if (elements.clear) elements.clear.hidden = !elements.input?.value;
  }

  function resetSearch() {
    setDemoMode(state.demoMode, false);
    announce(state.demoMode ? `전체 예시 도서 ${initialBooks.length}권입니다.` : "검색이 초기화되었습니다. 검색어를 입력해 주세요.");
    elements.input?.focus();
  }

  elements.demoToggle?.addEventListener("click", () => setDemoMode(!state.demoMode));

  elements.form?.addEventListener("submit", (event) => {
    event.preventDefault();
    search(elements.input?.value.trim() || "");
  });
  elements.input?.addEventListener("input", updateClearButton);
  elements.clear?.addEventListener("click", resetSearch);
  $$('[data-query]').forEach((button) => button.addEventListener("click", () => {
    if (elements.input) elements.input.value = button.dataset.query || "";
    updateClearButton();
    search(button.dataset.query || "");
  }));
  $$('[data-filter]').forEach((button) => button.addEventListener("click", () => {
    const filter = button.dataset.filter;
    state.filter = ["all", "placed", "borrowed", "unplaced", "checking"].includes(filter) ? filter : "all";
    refreshSelection();
    announce(`${button.textContent.trim()} 도서 ${filteredBooks().length}권입니다.`);
  }));
  elements.results?.addEventListener("click", (event) => {
    const card = event.target.closest("[data-book-id]");
    if (card) {
      const book = state.books.find((item) => String(item.id) === card.dataset.bookId);
      if (book) {
        chooseBook(book);
        Array.from(elements.results.querySelectorAll("[data-book-id]"))
          .find((result) => result.dataset.bookId === String(book.id))?.focus({ preventScroll: true });
        if (window.matchMedia("(max-width: 640px)").matches) {
          elements.selection?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
        }
      }
    }
    if (event.target.closest("[data-reset-search]")) resetSearch();
  });
  elements.map?.addEventListener("click", (event) => {
    const shelf = event.target.closest("[data-shelf]");
    if (!shelf) return;
    const shelfId = shelf.dataset.shelf;
    const side = shelf.dataset.face;
    openShelf(shelfId, false, side);
    elements.map.querySelector(`[data-shelf="${shelfId}"]${side ? `[data-face="${side}"]` : ""}`)?.focus({ preventScroll: true });
  });
  elements.map?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const shelf = event.target.closest("[data-shelf]");
    if (!shelf) return;
    event.preventDefault();
    const shelfId = shelf.dataset.shelf;
    const side = shelf.dataset.face;
    openShelf(shelfId, false, side);
    elements.map.querySelector(`[data-shelf="${shelfId}"]${side ? `[data-face="${side}"]` : ""}`)?.focus();
  });
  elements.sideTabs?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-side]");
    if (!button || !["left", "right"].includes(button.dataset.side)) return;
    state.side = button.dataset.side;
    renderMap();
    renderShelf();
    announce(`${state.viewingShelf} 서가 ${sideLabel(state.side)}을 보고 있습니다.`);
  });
  elements.sideTabs?.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    state.side = ["ArrowLeft", "Home"].includes(event.key) ? "left" : "right";
    renderMap();
    renderShelf();
    elements.sideTabs.querySelector(`[data-side="${state.side}"]`)?.focus();
  });
  elements.reset?.addEventListener("click", () => {
    if (!hasLocation(state.selected)) return;
    state.browsing = false;
    state.viewingShelf = state.selected.shelf;
    state.side = state.selected.side;
    renderMap();
    renderShelf();
    announce(`${state.selected.title}의 위치로 돌아왔습니다.`);
  });
  $("#browseShelves")?.addEventListener("click", (event) => {
    event.preventDefault();
    state.browsing = true;
    if (!state.viewingShelf) state.viewingShelf = "A01";
    renderSelection();
    renderMap();
    renderShelf();
    renderWorkspace();
    elements.map?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
    announce("서가 둘러보기. 배치도에서 서가를 선택해 주세요.");
  });

  $("#guideLink")?.addEventListener("click", (event) => {
    event.preventDefault();
    if (elements.guide) {
      elements.guide.hidden = false;
      elements.guide.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    }
  });

  // A fresh visit always starts with an empty search screen, even after a demo.
  setDemoMode(false, false);
})();
