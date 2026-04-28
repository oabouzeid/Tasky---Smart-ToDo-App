
"use strict";


// Storage keys
const STORAGE_KEYS = Object.freeze({
  tasks: "taskflow.tasks.v1",
  theme: "taskflow.theme.v1",
});

const state = {
  tasks: [],
  ui: {
    filter: "all", 
    search: "",
  },
};

// DOM helpers
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function uid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `id_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function formatDate(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// LocalStorage (safe)
function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}


// Tasks model

function normalizeTask(t) {
  const title = typeof t?.title === "string" ? t.title.trim() : "";
  const description = typeof t?.description === "string" ? t.description.trim() : "";
  const createdAt = typeof t?.createdAt === "string" ? t.createdAt : nowIso();
  const completed = Boolean(t?.completed);

  return {
    id: typeof t?.id === "string" && t.id ? t.id : uid(),
    title: title.slice(0, 80),
    description: description.slice(0, 240),
    createdAt,
    completed,
    order: typeof t?.order === "number" ? t.order : 0,
  };
}

function sortTasksInPlace(tasks) {
  tasks.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt));
}

function persistTasks() {
  saveJson(STORAGE_KEYS.tasks, state.tasks);
}

function loadTasks() {
  const raw = loadJson(STORAGE_KEYS.tasks, []);
  const tasks = Array.isArray(raw) ? raw.map(normalizeTask) : [];

  // Ensure stable order values
  sortTasksInPlace(tasks);
  tasks.forEach((t, idx) => {
    t.order = idx;
  });

  state.tasks = tasks;
  persistTasks();
}

function addTask({ title, description }) {
  const task = normalizeTask({
    id: uid(),
    title,
    description,
    createdAt: nowIso(),
    completed: false,
    order: state.tasks.length,
  });

  state.tasks.push(task);
  persistTasks();
  return task;
}

function updateTask(id, patch) {
  const idx = state.tasks.findIndex((t) => t.id === id);
  if (idx === -1) return null;

  const updated = normalizeTask({ ...state.tasks[idx], ...patch });
  // Preserve order unless explicitly changed
  if (typeof patch?.order !== "number") updated.order = state.tasks[idx].order;

  state.tasks[idx] = updated;
  persistTasks();
  return updated;
}

function deleteTask(id) {
  const idx = state.tasks.findIndex((t) => t.id === id);
  if (idx === -1) return false;
  state.tasks.splice(idx, 1);
  // Re-pack order after deletion for clean storage
  sortTasksInPlace(state.tasks);
  state.tasks.forEach((t, i) => (t.order = i));
  persistTasks();
  return true;
}

function clearCompleted() {
  const before = state.tasks.length;
  state.tasks = state.tasks.filter((t) => !t.completed);
  sortTasksInPlace(state.tasks);
  state.tasks.forEach((t, i) => (t.order = i));
  persistTasks();
  return before - state.tasks.length;
}


// Theme

function setTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  document.body.dataset.theme = next;
  document.documentElement.setAttribute("data-bs-theme", next);
  saveJson(STORAGE_KEYS.theme, next);
  syncThemeToggleUi(next);
}

function loadTheme() {
  const saved = loadJson(STORAGE_KEYS.theme, "light");
  setTheme(saved);
}

function syncThemeToggleUi(theme) {
  const btn = $("#themeToggleBtn");
  const icon = $("#themeToggleIcon");
  if (!btn || !icon) return;

  const isDark = theme === "dark";
  btn.setAttribute("aria-pressed", String(isDark));
  icon.className = isDark ? "fa-solid fa-sun" : "fa-solid fa-moon";
  btn.title = isDark ? "Switch to light mode" : "Switch to dark mode";
}


// Filtering + searching

function matchesFilter(task, filter) {
  if (filter === "completed") return task.completed;
  if (filter === "pending") return !task.completed;
  return true;
}

function matchesSearch(task, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    task.title.toLowerCase().includes(q) ||
    (task.description ? task.description.toLowerCase().includes(q) : false)
  );
}

function getVisibleTasks() {
  const filter = state.ui.filter;
  const search = state.ui.search;
  const tasks = [...state.tasks];
  sortTasksInPlace(tasks);
  return tasks.filter((t) => matchesFilter(t, filter) && matchesSearch(t, search));
}


// Rendering

function setActiveFilterButton(filter) {
  $$(".filter-btn").forEach((b) => {
    const active = b.dataset.filter === filter;
    b.classList.toggle("active", active);
  });
}

function renderStats() {
  const total = state.tasks.length;
  const completed = state.tasks.filter((t) => t.completed).length;
  const pending = total - completed;

  $("#remainingCount").textContent = String(pending);
  $("#completedCount").textContent = String(completed);
  $("#pendingCount").textContent = String(pending);

  const pct = total === 0 ? 0 : Math.round((completed / total) * 100);
  $("#progressBar").style.width = `${pct}%`;
  $("#progressLabel").textContent = `${pct}% completed`;
}

function renderEmptyState(visibleCount) {
  const empty = $("#emptyState");
  if (!empty) return;
  const shouldShow = state.tasks.length === 0 || visibleCount === 0;
  empty.classList.toggle("d-none", !shouldShow);

  const title = empty.querySelector("h3");
  const desc = empty.querySelector("p");
  if (!title || !desc) return;

  if (state.tasks.length === 0) {
    title.textContent = "No tasks yet";
    desc.textContent = "Add your first task to get started.";
  } else {
    title.textContent = "No matching tasks";
    desc.textContent = "Try a different filter or clear the search.";
  }
}

function taskCardHtml(task) {
  const created = formatDate(task.createdAt);
  const statusLabel = task.completed ? "Completed" : "Pending";
  const statusIcon = task.completed ? "fa-circle-check" : "fa-circle";
  const statusClass = task.completed ? "text-success" : "text-warning";

  const descHtml = task.description
    ? `<p class="task-desc">${escapeHtml(task.description)}</p>`
    : "";

  return `
    <article class="task ${task.completed ? "completed" : ""}" data-task-id="${escapeHtml(task.id)}">
      <div class="task-inner">
        <button class="task-handle" type="button" title="Drag to reorder" aria-label="Drag to reorder">
          <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
        </button>

        <div class="task-content">
          <div class="d-flex gap-3 align-items-start">
            <button
              class="task-check"
              type="button"
              aria-label="Mark task as ${task.completed ? "pending" : "completed"}"
              title="${task.completed ? "Mark as pending" : "Mark as completed"}"
              data-action="toggle"
            >
              <i class="fa-solid fa-check" aria-hidden="true"></i>
            </button>

            <div class="flex-grow-1">
              <h3 class="task-title">${escapeHtml(task.title)}</h3>
              ${descHtml}

              <div class="task-meta">
                <span class="task-chip" title="Created at">
                  <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                  <span>${escapeHtml(created)}</span>
                </span>
                <span class="task-chip ${statusClass}" title="Status">
                  <i class="fa-regular ${statusIcon}" aria-hidden="true"></i>
                  <span>${escapeHtml(statusLabel)}</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        <div class="task-actions">
          <button class="icon-btn" type="button" title="Edit" aria-label="Edit task" data-action="edit">
            <i class="fa-regular fa-pen-to-square" aria-hidden="true"></i>
          </button>
          <button class="icon-btn danger" type="button" title="Delete" aria-label="Delete task" data-action="delete">
            <i class="fa-regular fa-trash-can" aria-hidden="true"></i>
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderTasks({ animateNewId = null } = {}) {
  const list = $("#taskList");
  if (!list) return;

  const visible = getVisibleTasks();
  list.innerHTML = visible.map(taskCardHtml).join("");

  renderEmptyState(visible.length);
  renderStats();

  if (animateNewId) {
    const el = list.querySelector(`[data-task-id="${CSS.escape(animateNewId)}"]`);
    if (el) el.classList.add("enter");
  }
}


// Modals

let taskModal = null;
let deleteModal = null;

function openTaskModal({ mode, task = null }) {
  const titleEl = $("#taskModalTitle");
  const idInput = $("#taskIdInput");
  const titleInput = $("#taskTitleInput");
  const descInput = $("#taskDescInput");
  const form = $("#taskForm");

  if (!titleEl || !idInput || !titleInput || !descInput || !form) return;

  form.classList.remove("was-validated");

  const isEdit = mode === "edit" && task;
  titleEl.textContent = isEdit ? "Edit Task" : "Add Task";
  idInput.value = isEdit ? task.id : "";
  titleInput.value = isEdit ? task.title : "";
  descInput.value = isEdit ? task.description : "";
  syncDescCount();

  taskModal.show();
  setTimeout(() => titleInput.focus(), 150);
}

function openDeleteModal(task) {
  $("#confirmDeleteTaskId").value = task.id;
  $("#confirmDeleteTitle").textContent = task.title || "—";
  deleteModal.show();
}

// Events

function getTaskFromElement(el) {
  const card = el.closest("[data-task-id]");
  if (!card) return null;
  const id = card.getAttribute("data-task-id");
  return state.tasks.find((t) => t.id === id) || null;
}

function animateAndRemoveTaskCard(taskId) {
  const list = $("#taskList");
  if (!list) return;

  const el = list.querySelector(`[data-task-id="${CSS.escape(taskId)}"]`);
  if (!el) return;

  el.classList.add("exit");
  el.addEventListener(
    "animationend",
    () => {
      renderTasks();
    },
    { once: true }
  );
}

function syncDescCount() {
  const el = $("#taskDescInput");
  const counter = $("#descCount");
  if (!el || !counter) return;
  counter.textContent = String((el.value || "").length);
}

function setupSortable() {
  const list = $("#taskList");
  if (!list || typeof Sortable === "undefined") return;

  // eslint-disable-next-line no-new
  new Sortable(list, {
    animation: 160,
    handle: ".task-handle",
    ghostClass: "sortable-ghost",
    chosenClass: "sortable-chosen",
    dragClass: "sortable-drag",
    onEnd: () => {
      // Persist new order based on current DOM
      const ids = $$("[data-task-id]", list).map((el) => el.getAttribute("data-task-id"));
      const map = new Map(state.tasks.map((t) => [t.id, t]));

      const reordered = [];
      ids.forEach((id, idx) => {
        const task = map.get(id);
        if (!task) return;
        reordered.push({ ...task, order: idx });
      });

      // Include tasks not currently visible (keep their relative order after)
      const invisible = state.tasks
        .filter((t) => !ids.includes(t.id))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((t, idx) => ({ ...t, order: reordered.length + idx }));

      state.tasks = [...reordered, ...invisible].map(normalizeTask);
      persistTasks();
      renderTasks();
    },
  });
}

function wireEvents() {
  $("#year").textContent = String(new Date().getFullYear());

  $("#themeToggleBtn").addEventListener("click", () => {
    const current = document.body.dataset.theme === "dark" ? "dark" : "light";
    setTheme(current === "dark" ? "light" : "dark");
  });

  const openAdd = () => openTaskModal({ mode: "add" });
  $("#addTaskBtn").addEventListener("click", openAdd);
  $("#emptyAddBtn").addEventListener("click", openAdd);

  $("#clearCompletedBtn").addEventListener("click", () => {
    const removed = clearCompleted();
    if (removed > 0) renderTasks();
  });

  $$(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.ui.filter = btn.dataset.filter || "all";
      setActiveFilterButton(state.ui.filter);
      renderTasks();
    });
  });

  $("#searchInput").addEventListener("input", (e) => {
    state.ui.search = e.target.value || "";
    renderTasks();
  });

  $("#clearSearchBtn").addEventListener("click", () => {
    const input = $("#searchInput");
    input.value = "";
    state.ui.search = "";
    input.focus();
    renderTasks();
  });

  $("#taskDescInput").addEventListener("input", syncDescCount);

  $("#taskForm").addEventListener("submit", (e) => {
    e.preventDefault();

    const form = e.currentTarget;
    const id = $("#taskIdInput").value.trim();
    const title = $("#taskTitleInput").value.trim();
    const description = $("#taskDescInput").value.trim();

    if (!title) {
      form.classList.add("was-validated");
      return;
    }

    if (id) {
      updateTask(id, { title, description });
      taskModal.hide();
      renderTasks();
      return;
    }

    const created = addTask({ title, description });
    taskModal.hide();
    renderTasks({ animateNewId: created.id });
  });

  // Delegated actions on task list
  $("#taskList").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;

    const task = getTaskFromElement(btn);
    if (!task) return;

    const action = btn.getAttribute("data-action");
    if (action === "toggle") {
      updateTask(task.id, { completed: !task.completed });
      renderTasks();
      return;
    }

    if (action === "edit") {
      openTaskModal({ mode: "edit", task });
      return;
    }

    if (action === "delete") {
      openDeleteModal(task);
    }
  });

  $("#confirmDeleteBtn").addEventListener("click", () => {
    const id = $("#confirmDeleteTaskId").value.trim();
    if (!id) return;

    deleteModal.hide();
    const ok = deleteTask(id);
    if (ok) {
      // Animate removal if currently visible; fallback will re-render anyway
      animateAndRemoveTaskCard(id);
    }
  });

  // UX: allow Ctrl/Cmd+K to focus search
  document.addEventListener("keydown", (e) => {
    const isK = e.key.toLowerCase() === "k";
    if ((e.ctrlKey || e.metaKey) && isK) {
      e.preventDefault();
      $("#searchInput").focus();
    }
  });
}


// Boot

function init() {
  loadTheme();
  loadTasks();

  taskModal = new bootstrap.Modal($("#taskModal"));
  deleteModal = new bootstrap.Modal($("#confirmDeleteModal"));

  wireEvents();

  setActiveFilterButton(state.ui.filter);
  renderTasks();
  setupSortable();
}

document.addEventListener("DOMContentLoaded", init);

