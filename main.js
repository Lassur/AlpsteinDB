
const monthNames = ["Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember"];

function monthNumber(value) {
  if (typeof value !== "string" && typeof value !== "number") return 0;
  const text = String(value).trim().toLowerCase();
  if (/^(0?[1-9]|1[0-2])$/.test(text)) return Number(text);
  if (text === "maerz") return 3;
  return monthNames.findIndex(name => name.toLowerCase() === text) + 1;
}

function monthLabel(value) {
  return monthNames[monthNumber(value) - 1] || value;
}

document.addEventListener("DOMContentLoaded", () => {
  const apiUrl = "https://alpsteindb.onrender.com/api";
  const filterFields = ["Gipfel", "Route", "Buch", "Erstbegehung"];
  const filters = {
    VonJahr: document.getElementById("filterVonJahr"),
    BisJahr: document.getElementById("filterBisJahr"),
    Monat: document.getElementById("filterMonat"),
    Wer: document.getElementById("filterWer"),
    Notiz: document.getElementById("filterNotiz")
  };

  const tableWrapper = document.getElementById("tabelle-wrapper");
  const loadingSpinner = document.getElementById("loading-spinner");
  const loadingText = document.getElementById("loading");

  filterFields.forEach(field => {
    const el = document.getElementById("filter" + field);
    if (!el) {
      console.warn("Filterelement fehlt:", field);
    }
    filters[field] = el;
  });

  // Sicht initial verbergen
  hideLoadingSpinner();
  loadingText.style.display = "none";
  tableWrapper.style.display = "none";

  const paramKeys = {Gipfel:'gipfel', Route:'route', Buch:'buch', Erstbegehung:'erstbegehung', VonJahr:'von', BisJahr:'bis', Monat:'monat', Wer:'wer', Notiz:'notiz'};
  const status = document.getElementById('resultStatus');
  const chips = document.getElementById('activeFilters');
  let requestId = 0, filterLoadId = 0;
  function updateChips() {
    chips.replaceChildren();
    for (const [key,el] of Object.entries(filters)) {
      if (!el?.value) continue;
      const button = document.createElement('button'); button.type='button';
      const value = key === 'Monat' ? monthLabel(el.value) : el.value;
      button.textContent = key.replace('VonJahr','Von Jahr').replace('BisJahr','Bis Jahr') + ': ' + value + ' ×';
      button.addEventListener('click', () => { el.value=''; fetchDataIfFiltersSet(); loadFilters(); });
      chips.append(button);
    }
  }
  const initial = new URLSearchParams(location.search);
  for (const [key,param] of Object.entries(paramKeys)) {
    let value = initial.get(param); if (!value) continue;
    const el = filters[key];
    if (!el) continue;
    if (key === 'Monat') {
      // Bei geteilten Links die gültige Monatsauswahl bereits vor
      // dem Laden der verfügbaren Monatsoptionen wiederherstellen.
      if (!/^(0?[1-9]|1[0-2])$/.test(value)) continue;
      value = String(Number(value));
      if (!Array.from(el.options).some(option => option.value === value)) {
        el.add(new Option(monthLabel(value), value));
      }
    } else if (el.tagName === 'SELECT') {
      el.add(new Option(value,value));
    }
    el.value = value;
  }
  if (filters.Buch.value || filters.Erstbegehung.value) document.getElementById('advancedFilters').open = true;
  loadFilters();

  // Filteränderung => Daten laden
  Object.entries(filters).forEach(([key, el]) => {
    if (el && el.tagName === "SELECT") {
      el.addEventListener("change", () => {
        fetchDataIfFiltersSet();
        loadFilters();
      });
    }
  });

  filters.Wer?.addEventListener("input", () => {
	clearTimeout(window._werTimeout);
    window._werTimeout = setTimeout(() => {
      fetchDataIfFiltersSet();
      loadFilters();
    }, 500);
  });
	  
  filters.Notiz?.addEventListener("input", () => {
    clearTimeout(window._notizTimeout);
    window._notizTimeout = setTimeout(() => {
      fetchDataIfFiltersSet();
      loadFilters();
    }, 500);
  });

  function isAnyFilterSet() {
    return Object.values(filters).some(el => el?.value);
  }

  function fetchDataIfFiltersSet() {
    updateChips();
    const url = new URL(location.href);
    for (const [key,param] of Object.entries(paramKeys)) { if (filters[key]?.value) url.searchParams.set(param,filters[key].value); else url.searchParams.delete(param); }
    history.replaceState(null,'',url);
    if (isAnyFilterSet()) {
      fetchData();
    } else {
      ++requestId; hideLoadingSpinner(); clearTable(); status.textContent = "Wähle mindestens einen Filter.";
    }
  }

  function getFilterParams(excludeField = null) {
    const params = new URLSearchParams();
    filterFields.forEach(field => {
      const el = filters[field];
      if (field !== excludeField && el) {
        const val = el.value;
        if (val) params.append(field.toLowerCase(), val);
      }
    });

    const von = filters.VonJahr?.value;
    const bis = filters.BisJahr?.value;
    const wer = filters.Wer?.value;
    const monat = filters.Monat?.value;
    if (excludeField !== "Monat" && monat) params.append("monat", monat);

    if (excludeField !== "Jahr") {
      if (von) params.append("von", von);
      if (bis) params.append("bis", bis);
    }
    if (excludeField !== "Wer" && wer) {
      params.append("wer", wer);
    }

    const notiz = filters.Notiz?.value;
    if (excludeField !== "Notiz" && notiz) {
      params.append("notiz", notiz);
    }
    return params;
  }

  function loadFilters() {
    const loadId = ++filterLoadId;
    [...filterFields, "Jahr", "Monat"].forEach(field => {
      const select = field === "Jahr" ? null : filters[field];


      const params = getFilterParams(field === "Jahr" ? null : field);

      if (field === "Monat") {
        // Monatsoptionen berücksichtigen alle übrigen Filter.
      } else if (field === "Jahr") {
      params.delete("von");
      params.delete("bis");
      params.delete("wer");
      params.delete("notiz");	  
      } else {
        params.delete("von");
        params.delete("bis");
        if (field !== "Wer") {
          params.delete("wer");
        }
	    if (field !== "Notiz") {
          params.delete("notiz");
        }
      }

      fetch(`${apiUrl}/werte?feld=${encodeURIComponent(field)}&${params.toString()}`)
        .then(res => res.json())
        .then(data => {
          if (loadId !== filterLoadId || !Array.isArray(data)) return;
          const currentValue = select ? select.value : "";
          if (field === "Monat") {
            if (!select) return;
            const months = [...new Set(data.map(monthNumber).filter(Boolean))].sort((x, y) => x - y);
            select.innerHTML = '<option value="">Alle</option>';
            months.forEach(month => {
              const opt = document.createElement("option");
              opt.value = String(month);
              opt.textContent = monthNames[month - 1];
              select.appendChild(opt);
            });
            // Wie bei den übrigen Filtern eine zuvor gewählte, nun
            // nicht verfügbare Option beibehalten, statt die Suche zu erweitern.
            if (currentValue && !months.includes(Number(currentValue))) {
              const fallback = document.createElement("option");
              fallback.value = currentValue;
              fallback.textContent = monthLabel(currentValue) + " (nicht verfügbar)";
              select.appendChild(fallback);
            }
            select.value = currentValue;
          } else if (field === "Jahr") {
            const sorted = data.sort((a, b) => a - b);
            ["VonJahr", "BisJahr"].forEach(id => {
              const sel = filters[id];
              const val = sel?.value;
              if (!sel) return;
              sel.innerHTML = `<option value="">${id === "VonJahr" ? "Von Jahr" : "Bis Jahr"}...</option>`;
              let matched = false;
              sorted.forEach(j => {
                const opt = document.createElement("option");
                opt.value = j;
                opt.textContent = j;
                if (j == val) {
                  opt.selected = true;
                  matched = true;
                }
                sel.appendChild(opt);
              });
              if (!matched && val) {
                const fallback = document.createElement("option");
                fallback.value = val;
                fallback.textContent = val + " (nicht verfügbar)";
                fallback.selected = true;
                sel.insertBefore(fallback, sel.firstChild);
              }
            });
          } else if (select) {
            select.innerHTML = '<option value="">' + field + ' filtern...</option>';
            let matched = false;
            data.forEach(val => {
              const opt = document.createElement("option");
              opt.value = val;
              opt.textContent = val;
              if (val === currentValue) {
                opt.selected = true;
                matched = true;
              }
              select.appendChild(opt);
            });
            if (!matched && currentValue) {
              const fallback = document.createElement("option");
              fallback.value = currentValue;
              fallback.textContent = currentValue + " (nicht verfügbar)";
              fallback.selected = true;
              select.insertBefore(fallback, select.firstChild);
            }
          }
        })
        .catch(err => {
          console.error("Fehler beim Laden der Werte für", field, err);
        });
    });
  }

  
  let firebaseAuthPromise;
  async function getValidToken() {
    if (!localStorage.getItem("alpstein_token")) return null;
    if (!firebaseAuthPromise) {
      firebaseAuthPromise = (async () => {
        const { initializeApp, getApps } = await import("https://www.gstatic.com/firebasejs/11.8.0/firebase-app.js");
        const { getAuth } = await import("https://www.gstatic.com/firebasejs/11.8.0/firebase-auth.js");
        const firebaseConfig = {
      apiKey: "AIzaSyCufh8lycg-nO555jJv1GFqhToXsKTV-MM",
      authDomain: "alpsteindb.firebaseapp.com",
      projectId: "alpsteindb",
      storageBucket: "alpsteindb.firebasestorage.app",
      messagingSenderId: "910329566517",
      appId: "1:910329566517:web:ca31d3328cfb162ec5687c",
      measurementId: "G-GJQF1C7J7W"
    };
        const app = getApps().find(app => app.name === "[DEFAULT]") || initializeApp(firebaseConfig);
        const auth = getAuth(app);
        await auth.authStateReady();
        return auth;
      })().catch(err => { firebaseAuthPromise = null; throw err; });
    }
    const auth = await firebaseAuthPromise;
    if (!auth.currentUser || !auth.currentUser.emailVerified) return null;
    const token = await auth.currentUser.getIdToken();
    if (!localStorage.getItem("alpstein_token")) return null;
    localStorage.setItem("alpstein_token", token);
    return token;
  }

  async function fetchData() {
    const id = ++requestId;
    if (filters.VonJahr.value && filters.BisJahr.value && Number(filters.VonJahr.value)>Number(filters.BisJahr.value)) { clearTable(); hideLoadingSpinner(); status.textContent='Von Jahr darf nicht nach Bis Jahr liegen.'; return; }
    status.textContent='Einträge werden geladen …';
    showLoadingSpinner();
    const params = getFilterParams();
    params.append("limit", "50000");
    const url = `${apiUrl}/eintraege?${params.toString()}`;

    try {
      const token = await getValidToken();
      if (!token) {
        localStorage.removeItem("alpstein_token");
        window.location.href = "login.html";
        return;
      }

    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json"
      }
    });
    if (!response.ok) throw new Error("Serverfehler: " + response.status);
    const data = await response.json();
    if (id !== requestId) return;
    if (!Array.isArray(data)) throw new Error("Ungültige Antwort");
    await loadPeakColors();
    if (id !== requestId) return;
    renderNewTable(data);
    } catch (err) {
      console.error("Fehler beim Datenladen:", err);
      if (id === requestId) { clearTable(); status.textContent = "Die Daten konnten nicht geladen werden. Bitte versuche es erneut."; }
    } finally {
      if (id === requestId) hideLoadingSpinner();
    }
  }

  // Farbzuordnung bleibt unabhängig von Filter, Sortierung und Seitenwechsel stabil.
  const entryPalette = [
    ['#dbeafe','#1e40af'], ['#dcfce7','#166534'], ['#f3e8ff','#6b21a8'],
    ['#ffedd5','#9a3412'], ['#ccfbf1','#115e59'], ['#fce7f3','#9d174d'],
    ['#e0e7ff','#3730a3'], ['#cffafe','#155e75'], ['#fef3c7','#854d0e'],
    ['#ecfccb','#3f6212'], ['#ffe4e6','#9f1239'], ['#e2e8f0','#334155'],
    ['#fae8ff','#86198f'], ['#d1fae5','#065f46'], ['#e0f2fe','#075985'],
    ['#ede9fe','#5b21b6'], ['#fef9c3','#713f12'], ['#f5e6d3','#78350f'],
    ['#dcece9','#285c53'], ['#e8e5f0','#51416d'],
    ['#f8d7da','#842029'], ['#d8e4bc','#365314'], ['#d9e8ff','#244578'],
    ['#f7d9c4','#87451d'], ['#d6f0ef','#205e63'], ['#e8d5f5','#633579'],
    ['#f6d5e5','#842e59'], ['#d5e0f0','#354d70'], ['#f4e4a6','#74540c'],
    ['#cde9d4','#285b39'], ['#e8dfd3','#604b35'], ['#d5d6f4','#42458a'],
    ['#f5cfd0','#8a3438'], ['#c9e6f2','#245a70'], ['#e3edc5','#4d621d'],
    ['#f3d8ef','#78346d'], ['#f0d9b5','#79501f'], ['#cce5df','#24594e'],
    ['#e5d9e0','#674457'], ['#d9e2e8','#405866'],
    ['#f2dcbf','#75451e'], ['#d7ebf8','#23577a'], ['#e9f2d8','#425e25'],
    ['#f4dce9','#843b64'], ['#ddd7ef','#514080'], ['#d5eee2','#246047'],
    ['#f8e0d9','#893f32'], ['#dce3f6','#394c83'], ['#f1edcf','#65591e'],
    ['#e0d5cf','#65483a']
  ];
  // Alle Gipfel ohne Suchfilter laden; jede Farbe höchstens einmal vergeben.
  let peakColorsPromise;
  let peakColors = new Map();
  function loadPeakColors() {
    if (!peakColorsPromise) {
      peakColorsPromise = fetch(`${apiUrl}/werte?feld=Gipfel`)
        .then(response => {
          if (!response.ok) throw new Error("Gipfelliste: " + response.status);
          return response.json();
        })
        .then(values => {
          if (!Array.isArray(values)) throw new Error("Ungültige Gipfelliste");
          const names = [...new Set(values.filter(v => typeof v === 'string' && v.trim()))].sort();
          peakColors = new Map(names.slice(0, entryPalette.length).map((name, i) => [name, entryPalette[i]]));
        })
        .catch(error => {
          console.warn("Gipfelfarben konnten nicht geladen werden:", error);
          peakColorsPromise = null;
        });
    }
    return peakColorsPromise;
  }
  function entryColor(field, value) {
    if (field === 'Gipfel') return peakColors.get(value) || ['#f1f5f9', '#334155'];
    if (field === 'Buch' || (field === 'Route' && value.trim() === 'Keine Angabe')) return ['#f0f0f0', '#666666'];
    let hash = 2166136261;
    for (const char of field + ':' + value) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
    return entryPalette[(hash >>> 0) % entryPalette.length];
  }
  // Delegation funktioniert auch nach Sortierung und Seitenwechsel der Tabelle.
  tableWrapper.addEventListener('click', event => {
    const link = event.target.closest('a.entry-tag[data-field]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const field = link.dataset.field;
    if (field !== 'Gipfel' && field !== 'Route' && field !== 'Buch') return;
    event.preventDefault();
    const select = filters[field], value = link.dataset.value;
    if (!Array.from(select.options).some(option => option.value === value)) select.add(new Option(value, value));
    select.value = value;
    if (field === 'Buch') document.getElementById('advancedFilters').open = true;
    select.dispatchEvent(new Event('change'));
  });

  function renderNewTable(data) {
    status.textContent = data.length >= 1000 ? "1’000 Einträge geladen – die Limite ist erreicht. Bitte schränke die Suche bei Bedarf ein." : data.length.toLocaleString('de-CH') + ' Einträge geladen';
    const safe = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    function entryTag(field, value) {
      if (value == null || !String(value).trim()) return safe(value);
      const [bg, fg] = entryColor(field, String(value));
      const url = new URL(location.href);
      url.searchParams.set(paramKeys[field], value);
      return `<a class="entry-tag" data-field="${field}" data-value="${safe(value)}" href="${safe(url.href)}" style="--tag-bg:${bg};--tag-fg:${fg}" title="${field} filtern: ${safe(value)}">${safe(value)}</a>`;
    }
    function firstAscentTag(value) {
      const label = String(value ?? '').trim();
      if (/^ja(?:\s*\(|\s*$)/i.test(label)) return `<span class="entry-tag first-ascent" style="font-weight:400">${safe(value)}</span>`;
      if (label === 'Nein') return `<span class="entry-tag" style="--tag-bg:#f0f0f0;--tag-fg:#666666;font-weight:400">${safe(value)}</span>`;
      if (label === 'Vermeintliche Erstbegehung') return `<span class="entry-tag" style="--tag-bg:#ffedd5;--tag-fg:#9a3412;font-weight:400">${safe(value)}</span>`;
      return safe(value);
    }
    if (window.myDataTable) {
      window.myDataTable.destroy();
      window.myDataTable = null;
    }

    const oldTable = document.getElementById("gipfeltabelle");
    if (oldTable) oldTable.remove();

    if (!data.length) {
      tableWrapper.style.display = "none";
      return;
    }

    const table = document.createElement("table");
    table.id = "gipfeltabelle";
    table.innerHTML = `
      <thead>
        <tr>
          <th>DatabaseID</th>
          <th>Gipfel</th>
          <th>Datum</th>
          <th>Wer</th>
          <th>Tourenpartner <span tabindex="0" class="touren-info" title="Automatisch hergeleitet anhand identischer Angaben in Gipfel, Datum, Route unmerged und Notiz. Leere Routen und Notizen gelten als Übereinstimmung. Approximation: Fehlzuordnungen und nicht erkannte Tourenpartner sind möglich. Ein Gedankenstrich bedeutet keine ableitbaren Tourenpartner, nicht zwingend eine Alleinbesteigung." aria-label="Methodischer Hinweis zu Tourenpartnern">ⓘ</span></th>
          <th>Route</th>
		  <th>Route unmerged</th>
          <th>Notiz</th>
          <th>Buch</th>
          <th>Erstbegehung</th>
		  <th>Kommentar A.Koller</th>
        </tr>
      </thead>
      <tbody>
        ${data.map(e => `
          <tr>
            <td>${safe(e.Database_)}</td>
            <td>${entryTag("Gipfel", e.Gipfel)}</td>
            <td>${safe(e.Datum_JMT)}</td>
            <td>${safe(e.Wer)}</td>
            <td></td>
            <td>${entryTag("Route", e.Route)}</td>
			<td>${safe(e.Route_unmerged)}</td>
            <td>${safe(e.Notiz)}</td>
            <td>${entryTag("Buch", e.Buch)}</td>
            <td>${firstAscentTag(e.Erstbegehung)}</td>
			<td>${safe(e.Kommentar_A_Koller)}</td>
          </tr>`).join("")}
      </tbody>
    `;
    Array.from(table.tBodies[0].rows).forEach((row, i) => {
      const partners = data[i].Tourenpartner;
      function personLink(name) {
        const a = document.createElement('a'); a.className='person-link'; a.textContent=name;
        a.href='eintraege.html?wer='+encodeURIComponent(name); return a;
      }
      if (data[i].Wer) row.cells[3].replaceChildren(personLink(data[i].Wer));
      row.cells[4].textContent = Array.isArray(partners) ? (partners.length ? '' : '–') : 'Nicht verfügbar';
      if (Array.isArray(partners)) partners.forEach((name,k)=>{ if(k) row.cells[4].append(', '); row.cells[4].append(personLink(name)); });
    });
    tableWrapper.appendChild(table);

    {
      window.myDataTable = new simpleDatatables.DataTable("#gipfeltabelle", {
        perPage: 10,
        perPageSelect: [10, 20, 50, 100],
        labels: {
          placeholder: "Suchen...",
          perPage: "Einträge pro Seite",
          noRows: "Keine Einträge gefunden",
          info: "Zeige {start} bis {end} von {rows} Einträgen"
        }
      });
    }

    loadingText.style.display = "none";
    tableWrapper.style.display = "block";
  }

  function clearTable() {
    if (window.myDataTable) {
      window.myDataTable.destroy();
      window.myDataTable = null;
    }
    const oldTable = document.getElementById("gipfeltabelle");
    if (oldTable) oldTable.remove();
    tableWrapper.style.display = "none";
  }

  const resetButton = document.getElementById("resetFilters");
  resetButton.addEventListener("click", () => {
    Object.values(filters).forEach(el => {
      if (el?.tagName === "SELECT") el.value = "";
      if (el?.type === "text") el.value = "";
    });
    fetchDataIfFiltersSet();
    loadFilters();
  });
  fetchDataIfFiltersSet();

  function showLoadingSpinner() {
    loadingSpinner.style.display = "flex";
  }

  function hideLoadingSpinner() {
    loadingSpinner.style.display = "none";
  }
});





function getActiveFiltersText() {
  const filterMap = {
    "Gipfel": document.getElementById("filterGipfel"),
    "Route": document.getElementById("filterRoute"),
    "Buch": document.getElementById("filterBuch"),
    "Erstbegehung": document.getElementById("filterErstbegehung"),
    "Von Jahr": document.getElementById("filterVonJahr"),
    "Bis Jahr": document.getElementById("filterBisJahr"),
    "Monat": document.getElementById("filterMonat"),
    "Wer": document.getElementById("filterWer"),
    "Notiz": document.getElementById("filterNotiz")
  };

  const active = [];
  for (const [label, el] of Object.entries(filterMap)) {
    if (el && el.value) {
      const value = label === "Monat" ? monthLabel(el.value) : el.value;
      active.push(`${label} = ${value}`);
    }
  }
  return active.length ? active.join(", ") : "Keine Filter aktiv";
}


window.addEventListener("beforeprint", () => {
  const printHeader = document.getElementById("printHeader");
  const now = new Date();
  document.getElementById("druckZeit").textContent = now.toLocaleString('de-DE');
  document.getElementById("druckFilter").textContent = getActiveFiltersText();
  printHeader.style.display = "block";
});


window.addEventListener("afterprint", () => {
  document.getElementById("printHeader").style.display = "none";
});


function exportToExcel() {
  const table = document.getElementById("gipfeltabelle");
  if (!table) {
    alert("Keine Tabelle zum Exportieren gefunden.");
    return;
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.table_to_sheet(table);
  XLSX.utils.book_append_sheet(wb, ws, "Einträge");

  const now = new Date();
  const timestamp = now.toLocaleString('de-DE');
  const filters = getActiveFiltersText();

  const infoSheet = XLSX.utils.aoa_to_sheet([
    ["Projekt", "Andreas Koller – Projekt 'AlpsteinDB'"],
    ["Link", "https://lassur.github.io/AlpsteinDB/"],
    ["Exportzeitpunkt", timestamp],
    ["Verwendete Filter", filters],
    ["Tourenpartner", "Automatische Approximation anhand identischer Gipfel-, Datums-, Route-unmerged- und Notizangaben; leere Route und Notiz zählen. Keine historisch verifizierte Zuordnung."]
  ]);
  XLSX.utils.book_append_sheet(wb, infoSheet, "Info");

  XLSX.writeFile(wb, `Gipfelbuch_Export_${now.toISOString().slice(0,10)}.xlsx`);
}
