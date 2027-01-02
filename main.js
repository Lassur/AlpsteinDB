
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

  // Ältere Antworten dürfen neuere Filterauswahlen nicht überschreiben.
  let entryRequest = 0;
  let dropdownRequest = 0;

  // Dropdowns laden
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
    if (isAnyFilterSet()) {
      fetchData();
    } else {
      entryRequest++;
      clearTable();
      hideLoadingSpinner();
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
    const request = ++dropdownRequest;
    // Die zwölf Monate bleiben immer auswählbar, auch wenn es keine Treffer gibt.
    [...filterFields, "Jahr"].forEach(field => {
      const select = field === "Jahr" ? null : filters[field];
      const currentValue = select ? select.value : '';

      const params = getFilterParams(field === "Jahr" ? null : field);

      if (field === "Jahr") {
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
        .then(res => {
          if (!res.ok) throw new Error("Serverfehler: " + res.status);
          return res.json();
        })
        .then(data => {
          if (request !== dropdownRequest) return;
          if (field === "Jahr") {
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
    const request = ++entryRequest;
    clearTable();
    showLoadingSpinner();
    const params = getFilterParams();
    params.append("limit", "50000");
    const url = `${apiUrl}/eintraege?${params.toString()}`;

    try {
      const token = await getValidToken();
      if (request !== entryRequest) return;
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
    if (request !== entryRequest) return;
    renderNewTable(data);
    } catch (err) {
      if (request !== entryRequest) return;
      console.error("Fehler beim Datenladen:", err);
      alert("Die Daten konnten nicht geladen werden. Bitte versuche es erneut.");
    } finally {
      if (request === entryRequest) hideLoadingSpinner();
    }
  }

  function renderNewTable(data) {
    if (window.myDataTable) {
      window.myDataTable.destroy();
      window.myDataTable = null;
    }

    const oldTable = document.getElementById("gipfeltabelle");
    if (oldTable) oldTable.remove();

    if (!data.length) {
      loadingText.textContent = "Keine Einträge gefunden.";
      loadingText.style.display = "block";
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
            <td>${e.Database_ || ""}</td>
            <td>${e.Gipfel || ""}</td>
            <td>${e.Datum_JMT || ""}</td>
            <td>${e.Wer || ""}</td>
            <td></td>
            <td>${e.Route || ""}</td>
			<td>${e.Route_unmerged || ""}</td>
            <td>${e.Notiz || ""}</td>
            <td>${e.Buch || ""}</td>
            <td>${e.Erstbegehung || ""}</td>
			<td>${e.Kommentar_A_Koller || ""}</td>
          </tr>`).join("")}
      </tbody>
    `;
    Array.from(table.tBodies[0].rows).forEach((row, i) => {
      const partners = data[i].Tourenpartner;
      row.cells[4].textContent = Array.isArray(partners) ? (partners.join(", ") || "–") : "Nicht verfügbar";
    });
    tableWrapper.appendChild(table);

    setTimeout(() => {
      if (!table.isConnected) return;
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
    }, 100);

    loadingText.style.display = "none";
    tableWrapper.style.display = "block";
  }

  function clearTable() {
    loadingText.style.display = "none";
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
    entryRequest++;
    clearTimeout(window._werTimeout);
    clearTimeout(window._notizTimeout);
    hideLoadingSpinner();
    Object.values(filters).forEach(el => {
      if (el?.tagName === "SELECT") el.selectedIndex = 0;
      if (el?.type === "text") el.value = "";
    });
    clearTable();
    loadFilters();
  });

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
      const value = label === "Monat" ? el.selectedOptions[0]?.textContent || el.value : el.value;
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
