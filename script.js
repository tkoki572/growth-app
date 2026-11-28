const STORAGE_KEY = "selfGrowthAppState";
const OLD_TODO_STORAGE_KEY = "todos";
// 公開再開時は true に戻すだけで、保存済みのGardenと画面を再表示できます。
const GROWTH_GARDEN_ENABLED = false;
const MISSION_HISTORY_MAX_COUNT = 20;
const MISSION_HISTORY_PREVIEW_COUNT = 5;
const XP_RULES = Object.freeze({
  habit: 5,
  mission: 2,
  missionMaxCount: 3,
  missionThreeBonus: 2,
  todo: 1,
  todoMaxCount: 5,
  completionBonus: 2,
  levelThreshold: 40
});
const HABIT_THEMES = Object.freeze({
  balance: { label: "自分らしく続ける" },
  life: { label: "暮らしを整える" },
  body: { label: "体を育てる" },
  learning: { label: "学びを育てる" },
  mind: { label: "心を整える" },
  care: { label: "誰かを大切にする" }
});
const GUIDE_CONTENT = Object.freeze({
  habit: {
    title: "Habit｜毎日の習慣",
    lead: "毎日続けたい習慣を、ひとつ。",
    description: "「毎日、これだけは必ず続ける」\nたった一つの習慣を決めましょう。",
    example: "例：本を10分読む"
  },
  mission: {
    title: "Mission",
    lead: "今日、できたら嬉しいこと",
    description: "Missionは必ずやらなきゃいけないことではありません。\n「これができたらちょっと自分を褒められるな」と思うことを、Missionにしてみましょう。",
    example: "例：トイレを掃除する、ゴミを捨てる"
  },
  todo: {
    title: "Todo",
    lead: "いつかやること",
    description: "今日じゃなくてもいいことは、Todoに残しておきましょう。",
    example: "例：美容院を予約する、洗剤を買う"
  }
});
const GARDEN_THEMES = Object.freeze({
  consistency: {
    label: "積み重ね",
    treeId: "keyaki",
    treeLabel: "ケヤキ",
    message: "毎日の小さな一歩が、\n静かに積み重なっています。"
  },
  challenge: {
    label: "挑戦",
    treeId: "nara",
    treeLabel: "ナラ",
    message: "踏み出した一歩が、\n静かに根を広げています。"
  }
});
let levelUpAnimationPending = false;
let pendingXpAnimation = null;
let editContext = null;
let scheduleTaskId = null;
let selectedGardenTheme = null;
let gardenStartPending = false;

function formatLocalDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getLocalDateString(date = new Date()) {
  const appDate = new Date(date);
  appDate.setHours(appDate.getHours() - 3);
  return formatLocalDate(appDate);
}

function getPreviousDateString(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() - 1);
  return formatLocalDate(date);
}

function addDaysToDateString(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return formatLocalDate(date);
}

function formatDisplayDate(dateString) {
  const [, month, day] = dateString.split("-").map(Number);
  return `${month}月${day}日`;
}

function createInitialState() {
  return {
    version: 18,
    lastUsedDate: getLocalDateString(),
    habitStartHandledDate: null,
    missionPromptHandledDate: null,
    tutorialCompleted: false,
    totalPoints: 0,
    habit: {
      name: "",
      theme: "balance",
      completedToday: false,
      streak: 0,
      lastCompletedDate: null,
      startedDate: null,
      restartDate: null,
      completionBaseStreak: null,
      completionBaseDate: null,
      pointAwardDates: [],
      totalCompletedDays: 0
    },
    missions: [],
    missionHistory: [],
    habitHistory: [],
    tasks: [],
    daily: {
      date: getLocalDateString(),
      missionXpCount: 0,
      missionThreeBonusAwarded: false,
      todoXpCount: 0,
      achievementBonusAwarded: false,
      achievementBonusFinalized: false,
      completionBonusXp: 0
    },
    reflections: {},
    growthGarden: createInitialGardenState()
  };
}

function createInitialGardenState() {
  return {
    version: 1,
    selectedTheme: null,
    startedAt: null,
    startedDate: null,
    countedDates: [],
    lastCalculatedAt: null
  };
}

function mergeState(savedState) {
  const initialState = createInitialState();
  const savedHabit = savedState && savedState.habit ? savedState.habit : {};
  const savedDaily = savedState && savedState.daily ? savedState.daily : {};
  const savedMissions = Array.isArray(savedState?.missions) ? savedState.missions : [];
  const historySource = Array.isArray(savedState?.missionHistory)
    ? savedState.missionHistory
    : savedMissions.map((mission) => mission?.text);
  const missionHistory = [];
  historySource.forEach((text) => {
    const trimmed = typeof text === "string" ? text.trim() : "";
    if (!trimmed || missionHistory.some((entry) => getMissionKey(entry) === getMissionKey(trimmed))) return;
    missionHistory.push(trimmed);
  });
  const habitHistory = Array.isArray(savedState?.habitHistory)
    ? savedState.habitHistory.filter((record) =>
        record &&
        typeof record.id === "string" &&
        typeof record.name === "string" && record.name.trim() &&
        /^\d{4}-\d{2}-\d{2}$/.test(record.startedDate || "") &&
        /^\d{4}-\d{2}-\d{2}$/.test(record.endedDate || "") &&
        Number(record.streak) >= 3
      ).map((record) => ({
        id: record.id,
        name: record.name.trim(),
        startedDate: record.startedDate,
        endedDate: record.endedDate,
        streak: Math.max(3, Number(record.streak) || 0),
        savedAt: typeof record.savedAt === "string" ? record.savedAt : ""
      })).sort((first, second) =>
        (first.savedAt || first.endedDate).localeCompare(second.savedAt || second.endedDate)
      )
    : [];
  const isLegacyMissionXp = Number(savedState?.version) <= 14;
  const legacyMissionThreeBonus = isLegacyMissionXp &&
    savedMissions.length === XP_RULES.missionMaxCount &&
    savedMissions.every((mission) => mission.completed) &&
    savedMissions.some((mission) => (Number(mission.xpAwarded) || 0) > XP_RULES.mission);
  const oldMissionXp = savedMissions.reduce((sum, mission) => sum + (Number(mission.xpAwarded) || 0), 0);
  const normalizedMissionXp = savedMissions.reduce(
    (sum, mission) => sum + Math.min(Number(mission.xpAwarded) || 0, XP_RULES.mission),
    0
  );
  const missionMigrationAdjustment = isLegacyMissionXp
    ? normalizedMissionXp + (legacyMissionThreeBonus ? XP_RULES.missionThreeBonus : 0) - oldMissionXp
    : 0;
  const savedGarden = savedState?.growthGarden && typeof savedState.growthGarden === "object"
    ? savedState.growthGarden
    : {};
  const savedHabitDates = Array.isArray(savedHabit.pointAwardDates)
    ? [...new Set(savedHabit.pointAwardDates.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)))].sort()
    : [];
  const savedGardenDates = Array.isArray(savedGarden.countedDates)
    ? [...new Set(savedGarden.countedDates.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)))].sort()
    : [];
  const knownHabitDates = new Set([...savedHabitDates, ...savedGardenDates]);
  const savedStreak = Math.max(0, Number(savedHabit.streak) || 0);
  const inferredStartedDate = savedHabit.name && savedStreak > 0 && /^\d{4}-\d{2}-\d{2}$/.test(savedHabit.lastCompletedDate || "")
    ? addDaysToDateString(savedHabit.lastCompletedDate, -(savedStreak - 1))
    : savedHabit.name ? getLocalDateString() : null;

  return {
    ...initialState,
    ...(savedState || {}),
    version: 18,
    totalPoints: Math.max(0, (Number(savedState?.totalPoints) || 0) + missionMigrationAdjustment),
    tutorialCompleted: typeof savedState?.tutorialCompleted === "boolean"
      ? savedState.tutorialCompleted
      : true,
    habitStartHandledDate: /^\d{4}-\d{2}-\d{2}$/.test(savedState?.habitStartHandledDate || "")
      ? savedState.habitStartHandledDate
      : /^\d{4}-\d{2}-\d{2}$/.test(savedState?.missionPromptHandledDate || "")
        ? savedState.missionPromptHandledDate
        : null,
    missionPromptHandledDate: /^\d{4}-\d{2}-\d{2}$/.test(savedState?.missionPromptHandledDate || "")
      ? savedState.missionPromptHandledDate
      : null,
    habit: {
      ...initialState.habit,
      ...savedHabit,
      theme: HABIT_THEMES[savedHabit.theme] ? savedHabit.theme : "balance",
      streak: savedStreak,
      startedDate: /^\d{4}-\d{2}-\d{2}$/.test(savedHabit.startedDate || "")
        ? savedHabit.startedDate
        : inferredStartedDate,
      restartDate: /^\d{4}-\d{2}-\d{2}$/.test(savedHabit.restartDate || "")
        ? savedHabit.restartDate
        : null,
      completionBaseStreak: savedHabit.completionBaseStreak !== null &&
        savedHabit.completionBaseStreak !== undefined &&
        Number.isFinite(Number(savedHabit.completionBaseStreak))
        ? Math.max(0, Number(savedHabit.completionBaseStreak))
        : null,
      completionBaseDate: /^\d{4}-\d{2}-\d{2}$/.test(savedHabit.completionBaseDate || "")
        ? savedHabit.completionBaseDate
        : null,
      pointAwardDates: savedHabitDates,
      totalCompletedDays: Math.max(
        Number(savedHabit.totalCompletedDays) || 0,
        knownHabitDates.size,
        savedStreak
      )
    },
    daily: {
      ...initialState.daily,
      ...savedDaily,
      missionXpCount: Number(savedDaily.missionXpCount) || 0,
      missionThreeBonusAwarded: Boolean(
        savedDaily.missionThreeBonusAwarded || legacyMissionThreeBonus
      ),
      todoXpCount: Math.min(
        Number(savedDaily.todoXpCount ?? savedDaily.taskPointCount) || 0,
        XP_RULES.todoMaxCount
      ),
      achievementBonusFinalized: Boolean(savedDaily.achievementBonusFinalized),
      completionBonusXp: Number(savedDaily.completionBonusXp) ||
        (savedDaily.achievementBonusAwarded
          ? (Number(savedState?.version) <= 2 ? 10 : XP_RULES.completionBonus)
          : 0)
    },
    missions: savedMissions.length > 0
      ? savedMissions.map((mission) => ({
          ...mission,
          pointAwarded:
            typeof mission.pointAwarded === "boolean"
              ? mission.pointAwarded
              : Boolean(mission.completed),
          xpAwarded: isLegacyMissionXp
            ? Math.min(Number(mission.xpAwarded) || 0, XP_RULES.mission)
            : Number(mission.xpAwarded) || 0
        }))
      : [],
    missionHistory: missionHistory.slice(0, MISSION_HISTORY_MAX_COUNT),
    habitHistory,
    tasks: Array.isArray(savedState?.tasks)
      ? savedState.tasks.map((task) => ({
          ...task,
          xpAwarded: Number(task.xpAwarded) || 0,
          visibleFrom: typeof task.visibleFrom === "string" ? task.visibleFrom : null
        }))
      : [],
    reflections:
      savedState?.reflections && typeof savedState.reflections === "object"
        ? Object.fromEntries(
            Object.entries(savedState.reflections).map(([date, reflection]) => [
              date,
              { ...reflection, xpAwarded: Boolean(reflection?.xpAwarded) }
            ])
          )
        : {},
    growthGarden: {
      ...createInitialGardenState(),
      ...savedGarden,
      selectedTheme: GARDEN_THEMES[savedGarden.selectedTheme]
        ? savedGarden.selectedTheme
        : null,
      countedDates: savedGardenDates
    }
  };
}

function loadState() {
  try {
    const savedText = localStorage.getItem(STORAGE_KEY);
    if (savedText) {
      return mergeState(JSON.parse(savedText));
    }
  } catch (error) {
    console.warn("保存データを読み込めなかったため、初期状態で開始します。", error);
  }

  const initialState = createInitialState();

  // 旧TODOアプリのデータがあれば、通常タスクとして引き継ぎます。
  try {
    const oldTodos = JSON.parse(localStorage.getItem(OLD_TODO_STORAGE_KEY) || "[]");
    if (Array.isArray(oldTodos)) {
      initialState.tasks = oldTodos
        .filter((todo) => todo && typeof todo.text === "string")
        .map((todo) => ({
          id: todo.id || createId(),
          text: todo.text,
          completed: Boolean(todo.completed),
          pointAwarded: Boolean(todo.completed),
          xpAwarded: 0,
          visibleFrom: null,
          completedDate: null
        }));
      if (initialState.tasks.length > 0) initialState.tutorialCompleted = true;
    }
  } catch (error) {
    console.warn("旧TODOデータは読み込めませんでした。", error);
  }

  return initialState;
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function createId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

let state = loadState();
repairUncheckedHabitCompletion();
handleDateChange();
let habitCardExpanded = !state.habit.completedToday;
let missionCardExpanded = !isMissionComplete();
let todoCardExpanded = !canCollapseTodo();
let missionHistoryExpanded = false;
let pendingHabitAction = null;
let habitActionInProgress = false;
let dailyMissionTargetInput = null;
let missionHistoryContext = "home";
let onboardingStep = 0;
let onboardingDraft = { habit: "", missions: [], todos: [] };
let tutorialViewportBaseline = window.visualViewport?.height || window.innerHeight;
let inputSheetScrollY = 0;
let inputViewportBaseline = window.visualViewport?.height || window.innerHeight;

const elements = {
  homeView: document.getElementById("homeView"),
  themeView: document.getElementById("themeView"),
  gardenView: document.getElementById("gardenView"),
  gardenEntryButton: document.getElementById("gardenEntryButton"),
  themeOptions: [...document.querySelectorAll(".theme-option")],
  startGardenButton: document.getElementById("startGardenButton"),
  gardenSaveError: document.getElementById("gardenSaveError"),
  gardenThemeLabel: document.getElementById("gardenThemeLabel"),
  gardenHabitThemeLabel: document.getElementById("gardenHabitThemeLabel"),
  gardenStageLabel: document.getElementById("gardenStageLabel"),
  gardenHabitDays: document.getElementById("gardenHabitDays"),
  gardenLandscape: document.getElementById("gardenLandscape"),
  gardenBaseImage: document.getElementById("gardenBaseImage"),
  gardenTreeImage: document.getElementById("gardenTreeImage"),
  gardenImageFallback: document.getElementById("gardenImageFallback"),
  gardenMessage: document.getElementById("gardenMessage"),
  gardenFlowers: [...document.querySelectorAll(".garden-flower-layer i")],
  gardenPathStones: [...document.querySelectorAll(".garden-path-layer i")],
  gardenBird: document.querySelector(".garden-bird"),
  gardenButterfly: document.querySelector(".garden-butterfly"),
  currentDate: document.getElementById("currentDate"),
  helpButton: document.getElementById("helpButton"),
  habitHistoryButton: document.getElementById("habitHistoryButton"),
  levelCard: document.getElementById("progressCard"),
  levelUpNotice: document.getElementById("levelUpNotice"),
  levelText: document.getElementById("levelText"),
  pointText: document.getElementById("pointText"),
  levelRemainingText: document.getElementById("levelRemainingText"),
  levelProgress: document.getElementById("levelProgress"),
  totalPointText: document.getElementById("totalPointText"),
  totalHabitDays: document.getElementById("totalHabitDays"),
  habitForm: document.getElementById("habitForm"),
  habitCard: document.getElementById("habitCard"),
  habitCardBody: document.getElementById("habitCardBody"),
  habitCollapseButton: document.getElementById("habitCollapseButton"),
  habitMenu: document.getElementById("habitMenu"),
  habitRegisterButton: document.getElementById("habitRegisterButton"),
  habitRenameButton: document.getElementById("habitRenameButton"),
  habitChangeButton: document.getElementById("habitChangeButton"),
  habitThemeButton: document.getElementById("habitThemeButton"),
  habitDeleteButton: document.getElementById("habitDeleteButton"),
  habitInput: document.getElementById("habitInput"),
  habitThemeSelect: document.getElementById("habitThemeSelect"),
  habitCheckbox: document.getElementById("habitCheckbox"),
  habitCheckLabel: document.getElementById("habitCheckLabel"),
  habitName: document.getElementById("habitName"),
  habitCollapsedName: document.getElementById("habitCollapsedName"),
  habitCollapsedStreak: document.getElementById("habitCollapsedStreak"),
  habitStreak: document.getElementById("habitStreak"),
  missionForm: document.getElementById("missionForm"),
  missionAddDialog: document.getElementById("missionAddDialog"),
  missionCard: document.getElementById("missionCard"),
  missionCardBody: document.getElementById("missionCardBody"),
  missionCollapseButton: document.getElementById("missionCollapseButton"),
  missionOpenButton: document.getElementById("missionOpenButton"),
  missionInput: document.getElementById("missionInput"),
  missionError: document.getElementById("missionError"),
  missionAddError: document.getElementById("missionAddError"),
  missionEntryActions: document.getElementById("missionEntryActions"),
  missionCancelButton: document.getElementById("missionCancelButton"),
  missionHistoryOpenButton: document.getElementById("missionHistoryOpenButton"),
  missionHistoryDialog: document.getElementById("missionHistoryDialog"),
  missionHistoryList: document.getElementById("missionHistoryList"),
  missionHistoryToggleButton: document.getElementById("missionHistoryToggleButton"),
  missionHistoryError: document.getElementById("missionHistoryError"),
  missionHistoryCancelButton: document.getElementById("missionHistoryCancelButton"),
  missionList: document.getElementById("missionList"),
  missionCount: document.getElementById("missionCount"),
  todoCard: document.getElementById("todoCard"),
  todoCardBody: document.getElementById("todoCardBody"),
  todoCollapseButton: document.getElementById("todoCollapseButton"),
  taskForm: document.getElementById("taskForm"),
  taskAddDialog: document.getElementById("taskAddDialog"),
  taskCancelButton: document.getElementById("taskCancelButton"),
  taskOpenButton: document.getElementById("taskOpenButton"),
  taskInput: document.getElementById("taskInput"),
  taskError: document.getElementById("taskError"),
  taskList: document.getElementById("taskList"),
  taskCount: document.getElementById("taskCount"),
  futureTodoDetails: document.getElementById("futureTodoDetails"),
  futureTodoCount: document.getElementById("futureTodoCount"),
  futureTodoGroups: document.getElementById("futureTodoGroups"),
  editDialog: document.getElementById("editDialog"),
  editForm: document.getElementById("editForm"),
  editDialogTitle: document.getElementById("editDialogTitle"),
  editInput: document.getElementById("editInput"),
  editCancelButton: document.getElementById("editCancelButton"),
  editSubmitButton: document.getElementById("editSubmitButton"),
  habitThemeDialog: document.getElementById("habitThemeDialog"),
  habitThemeForm: document.getElementById("habitThemeForm"),
  habitThemeDialogSelect: document.getElementById("habitThemeDialogSelect"),
  habitThemeCancelButton: document.getElementById("habitThemeCancelButton"),
  habitStartDialog: document.getElementById("habitStartDialog"),
  habitStartDate: document.getElementById("habitStartDate"),
  habitStartName: document.getElementById("habitStartName"),
  habitStartStreak: document.getElementById("habitStartStreak"),
  habitStartMessage: document.getElementById("habitStartMessage"),
  habitStartButton: document.getElementById("habitStartButton"),
  dailyMissionDialog: document.getElementById("dailyMissionDialog"),
  dailyMissionDate: document.getElementById("dailyMissionDate"),
  dailyMissionForm: document.getElementById("dailyMissionForm"),
  dailyMissionInputs: document.getElementById("dailyMissionInputs"),
  dailyMissionError: document.getElementById("dailyMissionError"),
  dailyMissionAddButton: document.getElementById("dailyMissionAddButton"),
  dailyMissionHistoryOpenButton: document.getElementById("dailyMissionHistoryOpenButton"),
  dailyMissionLaterButton: document.getElementById("dailyMissionLaterButton"),
  dailyMissionSaveButton: document.getElementById("dailyMissionSaveButton"),
  onboardingDialog: document.getElementById("onboardingDialog"),
  onboardingProgress: document.getElementById("onboardingProgress"),
  onboardingContent: document.getElementById("onboardingContent"),
  helpDialog: document.getElementById("helpDialog"),
  helpContent: document.getElementById("helpContent"),
  helpCloseButton: document.getElementById("helpCloseButton"),
  habitHistoryDialog: document.getElementById("habitHistoryDialog"),
  habitHistoryList: document.getElementById("habitHistoryList"),
  habitHistoryCloseButton: document.getElementById("habitHistoryCloseButton"),
  habitConfirmDialog: document.getElementById("habitConfirmDialog"),
  habitConfirmTitle: document.getElementById("habitConfirmTitle"),
  habitConfirmMessage: document.getElementById("habitConfirmMessage"),
  habitConfirmCancelButton: document.getElementById("habitConfirmCancelButton"),
  habitConfirmSubmitButton: document.getElementById("habitConfirmSubmitButton"),
  habitGapDialog: document.getElementById("habitGapDialog"),
  habitGapDate: document.getElementById("habitGapDate"),
  habitGapName: document.getElementById("habitGapName"),
  habitGapStreak: document.getElementById("habitGapStreak"),
  habitGapDays: document.getElementById("habitGapDays"),
  habitContinuedButton: document.getElementById("habitContinuedButton"),
  habitRestartButton: document.getElementById("habitRestartButton"),
  scheduleDialog: document.getElementById("scheduleDialog"),
  scheduleDialogTitle: document.getElementById("scheduleDialogTitle"),
  scheduleDateForm: document.getElementById("scheduleDateForm"),
  scheduleDateInput: document.getElementById("scheduleDateInput"),
  scheduleCancelButton: document.getElementById("scheduleCancelButton")
};

applyFeatureVisibility();
updateVisualViewportHeight();
setUpEventListeners();
renderAll();
renderAppRoute();
if (!state.tutorialCompleted) startOnboarding();
else runMorningFlow();
window.setInterval(() => {
  refreshForCurrentDate();
}, 60000);

function refreshForCurrentDate() {
  const dateChanged = handleDateChange();
  if (dateChanged) {
    closeMorningDialogs();
    habitCardExpanded = true;
    missionCardExpanded = true;
    todoCardExpanded = !canCollapseTodo();
    renderAll();
  } else {
    renderCurrentDate();
  }

  if (!state.tutorialCompleted || elements.onboardingDialog.open) return;
  runMorningFlow();
}

function handleDateChange() {
  const today = getLocalDateString();
  const dueTasks = state.tasks.filter(
    (task) => task.visibleFrom && task.visibleFrom <= today
  );

  if (dueTasks.length > 0) {
    const futureTaskIds = new Set(dueTasks.map((task) => task.id));
    state.tasks = [
      ...state.tasks.filter((task) => !futureTaskIds.has(task.id)),
      ...dueTasks.map((task) => ({ ...task, visibleFrom: null }))
    ];
  }

  if (state.lastUsedDate === today && state.daily.date === today) {
    if (dueTasks.length > 0) saveState();
    return false;
  }

  state.lastUsedDate = today;
  state.habit.completedToday = false;
  state.habit.completionBaseStreak = null;
  state.habit.completionBaseDate = null;
  state.missions = [];
  state.tasks = state.tasks.filter((task) => !task.completed);
  state.daily = {
    date: today,
    missionXpCount: 0,
    missionThreeBonusAwarded: false,
    todoXpCount: 0,
    achievementBonusAwarded: false,
    achievementBonusFinalized: false,
    completionBonusXp: 0
  };
  saveState();
  return true;
}

function repairUncheckedHabitCompletion() {
  const today = getLocalDateString();
  if (state.habit.completedToday || state.habit.lastCompletedDate !== today || state.habit.pointAwardDates.includes(today)) return;
  const hasCompletionBase = state.habit.completionBaseStreak !== null;
  const baseStreak = Number(state.habit.completionBaseStreak);
  if (hasCompletionBase && Number.isFinite(baseStreak)) {
    state.habit.streak = Math.max(0, baseStreak);
    state.habit.lastCompletedDate = state.habit.completionBaseDate || null;
  } else {
    state.habit.streak = Math.max(0, state.habit.streak - 1);
    state.habit.lastCompletedDate = state.habit.streak > 0 ? getPreviousDateString(today) : null;
  }
  state.habit.completionBaseStreak = null;
  state.habit.completionBaseDate = null;
  saveState();
}

function setUpEventListeners() {
  window.addEventListener("pageshow", refreshForCurrentDate);
  window.addEventListener("focus", refreshForCurrentDate);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshForCurrentDate();
  });
  window.visualViewport?.addEventListener("resize", updateVisualViewportHeight);
  window.visualViewport?.addEventListener("scroll", updateVisualViewportHeight);
  window.addEventListener("orientationchange", () => {
    window.setTimeout(() => {
      tutorialViewportBaseline = window.visualViewport?.height || window.innerHeight;
      updateVisualViewportHeight();
    }, 250);
  });
  elements.gardenEntryButton.addEventListener("click", openGrowthGarden);
  elements.themeOptions.forEach((option) => {
    option.addEventListener("click", () => selectGardenTheme(option.dataset.theme));
  });
  elements.startGardenButton.addEventListener("click", startGrowthGarden);
  document.querySelectorAll("[data-garden-back]").forEach((button) => {
    button.addEventListener("click", () => { window.location.hash = ""; });
  });
  window.addEventListener("hashchange", renderAppRoute);
  elements.gardenBaseImage.addEventListener("error", showGardenImageFallback);
  elements.gardenBaseImage.addEventListener("load", hideGardenImageFallback);
  elements.gardenTreeImage.addEventListener("error", showGardenImageFallback);
  elements.gardenTreeImage.addEventListener("load", hideGardenImageFallback);
  elements.habitCollapseButton.addEventListener("click", () => toggleCard("habit"));
  elements.missionCollapseButton.addEventListener("click", () => toggleCard("mission"));
  elements.todoCollapseButton.addEventListener("click", () => toggleCard("todo"));
  elements.habitForm.addEventListener("submit", saveHabitName);
  elements.habitRegisterButton.addEventListener("click", openHabitRegistrationDialog);
  elements.habitCheckbox.addEventListener("change", toggleHabit);
  elements.habitRenameButton.addEventListener("click", () => openEditDialog("habit-rename"));
  elements.habitChangeButton.addEventListener("click", openHabitChangeDialog);
  elements.habitThemeButton.addEventListener("click", openHabitThemeDialog);
  elements.habitDeleteButton.addEventListener("click", openHabitDeleteConfirmation);
  elements.habitThemeForm.addEventListener("submit", saveHabitTheme);
  elements.habitThemeCancelButton.addEventListener("click", () => elements.habitThemeDialog.close());
  elements.habitStartButton.addEventListener("click", completeHabitStart);
  elements.habitStartDialog.addEventListener("cancel", (event) => event.preventDefault());
  elements.dailyMissionDialog.addEventListener("cancel", (event) => event.preventDefault());
  elements.dailyMissionForm.addEventListener("submit", saveDailyMissions);
  elements.dailyMissionAddButton.addEventListener("click", addDailyMissionInput);
  elements.dailyMissionHistoryOpenButton.addEventListener("click", () => openMissionHistoryDialog("daily"));
  elements.dailyMissionLaterButton.addEventListener("click", dismissDailyMissionPrompt);
  elements.dailyMissionInputs.addEventListener("input", updateDailyMissionPrompt);
  elements.dailyMissionInputs.addEventListener("focusin", (event) => {
    if (event.target.matches("input")) dailyMissionTargetInput = event.target;
  });
  elements.helpButton.addEventListener("click", openHelpDialog);
  elements.helpCloseButton.addEventListener("click", () => elements.helpDialog.close());
  elements.habitHistoryButton.addEventListener("click", openHabitHistoryDialog);
  elements.habitHistoryCloseButton.addEventListener("click", () => elements.habitHistoryDialog.close());
  elements.habitConfirmCancelButton.addEventListener("click", closeHabitConfirmation);
  elements.habitConfirmSubmitButton.addEventListener("click", confirmHabitAction);
  elements.habitGapDialog.addEventListener("cancel", (event) => event.preventDefault());
  elements.habitContinuedButton.addEventListener("click", continueHabitThroughMissingDays);
  elements.habitRestartButton.addEventListener("click", restartHabitFromToday);
  elements.onboardingDialog.addEventListener("cancel", (event) => event.preventDefault());
  elements.onboardingDialog.addEventListener("focusin", handleOnboardingFocus);
  elements.onboardingDialog.addEventListener("focusout", () => {
    window.setTimeout(updateVisualViewportHeight, 80);
  });
  elements.missionOpenButton.addEventListener("click", openMissionAddDialog);
  elements.missionHistoryOpenButton.addEventListener("click", () => openMissionHistoryDialog("home"));
  elements.missionForm.addEventListener("submit", addMission);
  elements.missionCancelButton.addEventListener("click", closeMissionAddDialog);
  elements.missionHistoryToggleButton.addEventListener("click", () => {
    missionHistoryExpanded = !missionHistoryExpanded;
    renderMissionHistoryDialog();
  });
  elements.missionHistoryCancelButton.addEventListener("click", () => elements.missionHistoryDialog.close());
  elements.taskOpenButton.addEventListener("click", () => openQuickAdd("task"));
  elements.taskForm.addEventListener("submit", addTask);
  elements.taskCancelButton.addEventListener("click", () => closeQuickAdd("task"));
  elements.editForm.addEventListener("submit", saveEditedItem);
  elements.editCancelButton.addEventListener("click", () => elements.editDialog.close());
  elements.scheduleDialog.querySelectorAll("[data-schedule-days]").forEach((button) => {
    button.addEventListener("click", () => scheduleTaskByDays(Number(button.dataset.scheduleDays)));
  });
  elements.scheduleDateForm.addEventListener("submit", scheduleTaskByDate);
  elements.scheduleCancelButton.addEventListener("click", () => elements.scheduleDialog.close());
  document.querySelectorAll("dialog.input-sheet").forEach((dialog) => {
    dialog.addEventListener("close", releaseInputSheetBackground);
  });
  document.addEventListener("toggle", closeOtherMenus, true);
  document.addEventListener("click", closeMenusFromOutside);
}

function updateVisualViewportHeight() {
  const viewport = window.visualViewport;
  const height = viewport?.height || window.innerHeight;
  const width = viewport?.width || window.innerWidth;
  const focusedInput = elements.onboardingDialog?.open &&
    elements.onboardingDialog.contains(document.activeElement) &&
    document.activeElement.matches("input");
  const keyboardOpen = Boolean(viewport && focusedInput && height < tutorialViewportBaseline - 80);
  if (!focusedInput && height > tutorialViewportBaseline - 40) {
    tutorialViewportBaseline = height;
  }
  const root = document.documentElement;
  root.style.setProperty("--app-visual-viewport-height", `${Math.round(height)}px`);
  root.style.setProperty("--app-visual-viewport-width", `${Math.round(width)}px`);
  root.style.setProperty("--app-visual-viewport-top", `${Math.round(viewport?.offsetTop || 0)}px`);
  root.style.setProperty("--app-visual-viewport-left", `${Math.round(viewport?.offsetLeft || 0)}px`);
  const inputSheetFocused = document.activeElement?.closest?.("dialog.input-sheet[open]");
  const inputKeyboardOpen = Boolean(
    inputSheetFocused && viewport && height < inputViewportBaseline - 80
  );
  const keyboardInset = inputKeyboardOpen
    ? getInputKeyboardInset(height, viewport.offsetTop || 0)
    : 0;
  root.style.setProperty("--app-keyboard-inset", `${Math.round(keyboardInset)}px`);
  if (inputKeyboardOpen) inputSheetFocused.classList.remove("keyboard-pending");
  root.classList.toggle("tutorial-keyboard-open", keyboardOpen);
  if (keyboardOpen) window.requestAnimationFrame(keepFocusedOnboardingInputVisible);
}

function getInputKeyboardInset(viewportHeight, viewportOffsetTop = 0) {
  return Math.max(0, inputViewportBaseline - viewportHeight - viewportOffsetTop);
}

function handleOnboardingFocus(event) {
  if (!event.target.matches("input")) return;
  updateVisualViewportHeight();
  window.setTimeout(updateVisualViewportHeight, 120);
  window.setTimeout(updateVisualViewportHeight, 360);
}

function keepFocusedOnboardingInputVisible() {
  const input = document.activeElement;
  const panel = elements.onboardingDialog.querySelector(".onboarding-panel");
  if (!input?.matches("input") || !panel) return;
  const inputRect = input.getBoundingClientRect();
  const panelRect = panel.getBoundingClientRect();
  const safeTop = panelRect.top + 18;
  const safeBottom = panelRect.bottom - 24;
  if (inputRect.bottom > safeBottom) {
    panel.scrollTop += inputRect.bottom - safeBottom;
  } else if (inputRect.top < safeTop) {
    panel.scrollTop -= safeTop - inputRect.top;
  }
}

function applyFeatureVisibility() {
  elements.gardenEntryButton.hidden = !GROWTH_GARDEN_ENABLED;
}

function formatMorningDate(dateString = getLocalDateString()) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
  return `${month}月${day}日（${weekdays[date.getDay()]}）`;
}

function isMorningDialogOpen() {
  return elements.habitGapDialog.open || elements.habitStartDialog.open || elements.dailyMissionDialog.open;
}

function closeMorningDialogs() {
  [elements.habitGapDialog, elements.habitStartDialog, elements.dailyMissionDialog].forEach((dialog) => {
    if (dialog.open) dialog.close();
  });
}

function openMorningDialog(dialog) {
  if (dialog.open) return;
  dialog.showModal();
  dialog.tabIndex = -1;
  const screen = dialog.querySelector(".morning-screen");
  window.requestAnimationFrame(() => {
    if (!dialog.open) return;
    dialog.focus({ preventScroll: true });
    if (screen) screen.scrollTop = 0;
  });
}

function runMorningFlow() {
  if (isMorningDialogOpen()) return true;
  if (showHabitGapPromptIfNeeded()) return true;
  if (showHabitStartPromptIfNeeded()) return true;
  return showDailyMissionPromptIfNeeded();
}

function renderHabitStartPrompt() {
  const streak = Math.max(0, Number(state.habit.streak) || 0);
  elements.habitStartDate.textContent = formatMorningDate();
  elements.habitStartName.textContent = state.habit.name;
  elements.habitStartStreak.replaceChildren();
  if (streak > 0) {
    const number = document.createElement("strong");
    const unit = document.createElement("span");
    number.textContent = String(streak);
    unit.textContent = "日継続中";
    elements.habitStartStreak.append(number, unit);
    elements.habitStartMessage.textContent = "今日も、ひとつ積み重ねよう。";
  } else {
    const start = document.createElement("strong");
    start.className = "morning-streak-start";
    start.textContent = "今日からスタート";
    elements.habitStartStreak.append(start);
    elements.habitStartMessage.textContent = "今日から、また一歩ずつ。";
  }
}

function showHabitStartPromptIfNeeded() {
  const today = getLocalDateString();
  if (!state.habit.name || state.habitStartHandledDate === today) return false;
  renderHabitStartPrompt();
  openMorningDialog(elements.habitStartDialog);
  return true;
}

function completeHabitStart() {
  state.habitStartHandledDate = getLocalDateString();
  saveState();
  elements.habitStartDialog.close();
  showDailyMissionPromptIfNeeded();
}

function showDailyMissionPromptIfNeeded() {
  const today = getLocalDateString();
  if (state.missionPromptHandledDate === today) return false;
  if (state.missions.length > 0) {
    state.missionPromptHandledDate = today;
    saveState();
    return false;
  }
  elements.dailyMissionDate.textContent = formatMorningDate(today);
  elements.dailyMissionInputs.innerHTML = "";
  elements.dailyMissionError.textContent = "";
  dailyMissionTargetInput = null;
  addDailyMissionInput();
  openMorningDialog(elements.dailyMissionDialog);
  return true;
}

function showInputSheet(dialog, input, selectText = false) {
  if (!dialog || dialog.open) return;
  inputSheetScrollY = window.scrollY;
  inputViewportBaseline = window.visualViewport?.height || window.innerHeight;
  document.documentElement.classList.add("input-sheet-open");
  document.body.style.position = "fixed";
  document.body.style.top = `-${inputSheetScrollY}px`;
  document.body.style.right = "0";
  document.body.style.left = "0";
  document.body.style.width = "100%";
  if (/iP(?:hone|ad|od)/.test(navigator.userAgent) && window.visualViewport) {
    dialog.classList.add("keyboard-pending");
  }
  dialog.showModal();
  window.requestAnimationFrame(() => {
    input?.focus({ preventScroll: true });
    if (selectText) input?.select();
    updateVisualViewportHeight();
  });
}

function releaseInputSheetBackground() {
  if (document.querySelector("dialog.input-sheet[open]")) return;
  document.documentElement.classList.remove("input-sheet-open");
  document.body.style.position = "";
  document.body.style.top = "";
  document.body.style.right = "";
  document.body.style.left = "";
  document.body.style.width = "";
  document.querySelectorAll("dialog.input-sheet.keyboard-pending").forEach((dialog) => {
    dialog.classList.remove("keyboard-pending");
  });
  document.documentElement.style.setProperty("--app-keyboard-inset", "0px");
  window.scrollTo(0, inputSheetScrollY);
}

function getDateDistance(fromDate, toDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate || "") || !/^\d{4}-\d{2}-\d{2}$/.test(toDate || "")) return 0;
  const [fromYear, fromMonth, fromDay] = fromDate.split("-").map(Number);
  const [toYear, toMonth, toDay] = toDate.split("-").map(Number);
  return Math.round(
    (Date.UTC(toYear, toMonth - 1, toDay) - Date.UTC(fromYear, fromMonth - 1, fromDay)) / 86400000
  );
}

function getMissingHabitDayCount() {
  if (!state.habit.name || state.habit.completedToday) return 0;
  if (state.habit.lastCompletedDate) {
    return Math.max(0, getDateDistance(state.habit.lastCompletedDate, getLocalDateString()) - 1);
  }
  if (state.habit.startedDate) {
    return Math.max(0, getDateDistance(state.habit.startedDate, getLocalDateString()));
  }
  return 0;
}

function showHabitGapPromptIfNeeded() {
  const missingDays = getMissingHabitDayCount();
  if (missingDays === 0) return false;
  elements.habitGapDate.textContent = formatMorningDate();
  elements.habitGapName.textContent = state.habit.name;
  elements.habitGapStreak.textContent = `${Math.max(0, Number(state.habit.streak) || 0)}日継続`;
  elements.habitGapDays.textContent = `${missingDays}日間の未記録`;
  openMorningDialog(elements.habitGapDialog);
  return true;
}

function finalizeHabitPeriod() {
  const streak = Math.max(0, Number(state.habit.streak) || 0);
  const startedDate = state.habit.startedDate;
  const endedDate = state.habit.lastCompletedDate;
  if (
    !state.habit.name ||
    streak < 3 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(startedDate || "") ||
    !/^\d{4}-\d{2}-\d{2}$/.test(endedDate || "")
  ) return null;
  const existing = state.habitHistory.find((record) =>
    record.name === state.habit.name &&
    record.startedDate === startedDate &&
    record.endedDate === endedDate &&
    record.streak === streak
  );
  if (existing) return existing;
  const record = {
    id: createId(),
    name: state.habit.name,
    startedDate,
    endedDate,
    streak,
    savedAt: new Date().toISOString()
  };
  state.habitHistory.push(record);
  return record;
}

function finalizeDailyAchievementXp() {
  if (state.daily.achievementBonusAwarded) state.daily.achievementBonusFinalized = true;
}

function continueHabitThroughMissingDays() {
  const missingDays = getMissingHabitDayCount();
  if (missingDays > 0) {
    const confirmedStreak = state.habit.lastCompletedDate
      ? Math.max(1, state.habit.streak)
      : 0;
    state.habit.streak = confirmedStreak + missingDays;
    state.habit.totalCompletedDays += missingDays;
    state.habit.lastCompletedDate = getPreviousDateString(getLocalDateString());
    state.habit.completionBaseStreak = null;
    state.habit.completionBaseDate = null;
    saveState();
    renderAll();
  }
  elements.habitGapDialog.close();
  showHabitStartPromptIfNeeded();
}

function restartHabitFromToday() {
  const today = getLocalDateString();
  finalizeHabitPeriod();
  finalizeDailyAchievementXp();
  state.habit.completedToday = false;
  state.habit.streak = 0;
  state.habit.lastCompletedDate = null;
  state.habit.startedDate = today;
  state.habit.restartDate = today;
  state.habit.completionBaseStreak = null;
  state.habit.completionBaseDate = null;
  habitCardExpanded = true;
  saveState();
  renderAll();
  elements.habitGapDialog.close();
  showHabitStartPromptIfNeeded();
}

function formatHabitHistoryPeriod(startedDate, endedDate) {
  const [startYear, startMonth, startDay] = startedDate.split("-");
  const [endYear, endMonth, endDay] = endedDate.split("-");
  const start = `${startYear}/${startMonth}/${startDay}`;
  const end = startYear === endYear ? `${endMonth}/${endDay}` : `${endYear}/${endMonth}/${endDay}`;
  return `${start}〜${end}`;
}

function renderHabitHistory() {
  elements.habitHistoryList.replaceChildren();
  if (state.habitHistory.length === 0) {
    const empty = document.createElement("p");
    empty.className = "habit-history-empty";
    empty.textContent = "まだ記録はありません";
    elements.habitHistoryList.append(empty);
    return;
  }
  state.habitHistory.forEach((record) => {
    const entry = document.createElement("article");
    entry.className = "habit-history-entry";
    const period = document.createElement("p");
    period.className = "habit-history-period";
    period.textContent = formatHabitHistoryPeriod(record.startedDate, record.endedDate);
    const name = document.createElement("p");
    name.className = "habit-history-name";
    name.textContent = record.name;
    const streak = document.createElement("p");
    streak.className = "habit-history-streak";
    streak.textContent = `${record.streak}日間`;
    entry.append(period, name, streak);
    elements.habitHistoryList.append(entry);
  });
}

function openHabitHistoryDialog() {
  renderHabitHistory();
  elements.habitHistoryDialog.showModal();
  window.requestAnimationFrame(() => {
    elements.habitHistoryList.scrollTop = elements.habitHistoryList.scrollHeight;
  });
}

function startOnboarding() {
  onboardingStep = 0;
  onboardingDraft = { habit: "", missions: [], todos: [] };
  elements.homeView.hidden = true;
  elements.homeView.setAttribute("aria-hidden", "true");
  document.documentElement.classList.add("onboarding-active");
  renderOnboardingStep();
  elements.onboardingDialog.showModal();
  updateVisualViewportHeight();
}

function renderGuideCopy(key) {
  const guide = GUIDE_CONTENT[key];
  return `<h2>${guide.title}</h2><p class="onboarding-lead">${guide.lead}</p><p class="onboarding-description">${guide.description.replace("\n", "<br>")}</p><p class="onboarding-example">${guide.example}</p>`;
}

function renderOnboardingStep() {
  const steps = ["Welcome", "Habit", "Mission", "Todo"];
  elements.onboardingProgress.textContent = `${onboardingStep + 1} / ${steps.length}`;
  if (onboardingStep === 0) {
    elements.onboardingContent.innerHTML = `<div class="onboarding-welcome"><p class="onboarding-brand">Rypace</p><h2>昨日の自分より、少し前へ。</h2><p class="onboarding-lead">自分だけのリズムで、自分の歩幅で。</p><p>Rypaceでは、<strong>Habit・Mission・Todo</strong>を使って、毎日の小さな達成を積み重ねていきます。</p><button class="onboarding-primary" type="button" data-onboarding-next>はじめる</button></div>`;
  } else if (onboardingStep === 1) {
    elements.onboardingContent.innerHTML = `${renderGuideCopy("habit")}<input class="onboarding-single-input" type="text" maxlength="50" placeholder="習慣を入力" aria-label="習慣を入力" value="${escapeAttribute(onboardingDraft.habit)}"><button class="onboarding-primary" type="button" data-onboarding-next disabled>次へ</button>`;
  } else {
    const key = onboardingStep === 2 ? "mission" : "todo";
    const values = key === "mission" ? onboardingDraft.missions : onboardingDraft.todos;
    elements.onboardingContent.innerHTML = `${renderGuideCopy(key)}<div class="onboarding-inputs"></div><button class="add-trigger onboarding-add" type="button">＋追加</button><div class="onboarding-actions"><button class="secondary-button" type="button" data-onboarding-skip>あとで</button><button class="onboarding-primary" type="button" data-onboarding-next>${key === "mission" ? "次へ" : "Rypaceをはじめる"}</button></div>`;
    const inputs = elements.onboardingContent.querySelector(".onboarding-inputs");
    (values.length ? values : [""]).forEach((value) => appendOnboardingInput(inputs, key, value));
    updateOnboardingAddButton(key);
    elements.onboardingContent.querySelector(".onboarding-add").addEventListener("click", () => {
      appendOnboardingInput(inputs, key, "");
      updateOnboardingAddButton(key);
      inputs.lastElementChild.focus();
    });
  }
  bindOnboardingControls();
}

function escapeAttribute(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function appendOnboardingInput(container, key, value) {
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = key === "mission" ? 80 : 100;
  input.placeholder = key === "mission" ? "Missionを入力" : "Todoを入力";
  input.value = value;
  container.appendChild(input);
}

function updateOnboardingAddButton(key) {
  const max = key === "mission" ? XP_RULES.missionMaxCount : 3;
  const button = elements.onboardingContent.querySelector(".onboarding-add");
  button.hidden = elements.onboardingContent.querySelectorAll(".onboarding-inputs input").length >= max;
}

function bindOnboardingControls() {
  const next = elements.onboardingContent.querySelector("[data-onboarding-next]");
  const skip = elements.onboardingContent.querySelector("[data-onboarding-skip]");
  const habitInput = elements.onboardingContent.querySelector(".onboarding-single-input");
  if (habitInput) {
    habitInput.addEventListener("input", () => { next.disabled = !habitInput.value.trim(); });
    next.disabled = !habitInput.value.trim();
    habitInput.focus({ preventScroll: true });
  }
  next.addEventListener("click", () => advanceOnboarding(false));
  if (skip) skip.addEventListener("click", () => advanceOnboarding(true));
}

function advanceOnboarding(skip = false) {
  if (onboardingStep === 1) {
    const value = elements.onboardingContent.querySelector("input").value.trim();
    if (!value) return;
    onboardingDraft.habit = value;
  } else if (onboardingStep === 2 || onboardingStep === 3) {
    const key = onboardingStep === 2 ? "missions" : "todos";
    onboardingDraft[key] = skip ? [] : [...elements.onboardingContent.querySelectorAll(".onboarding-inputs input")].map((input) => input.value.trim()).filter(Boolean);
  }
  if (onboardingStep < 3) {
    onboardingStep += 1;
    renderOnboardingStep();
    return;
  }
  finishOnboarding();
}

function finishOnboarding() {
  state.habit.name = onboardingDraft.habit;
  state.habit.startedDate = getLocalDateString();
  state.habit.restartDate = null;
  state.habit.streak = 0;
  state.habit.lastCompletedDate = null;
  state.missions = onboardingDraft.missions.map(createMissionEntry);
  rememberMissionTexts(onboardingDraft.missions);
  state.tasks.push(...onboardingDraft.todos.map(createTaskEntry));
  state.tutorialCompleted = true;
  state.habitStartHandledDate = getLocalDateString();
  state.missionPromptHandledDate = getLocalDateString();
  habitCardExpanded = true;
  missionCardExpanded = true;
  todoCardExpanded = onboardingDraft.todos.length > 0;
  saveState();
  renderAll();
  elements.onboardingDialog.close();
  document.documentElement.classList.remove("tutorial-keyboard-open");
  document.documentElement.classList.remove("onboarding-active");
  elements.homeView.hidden = false;
  elements.homeView.removeAttribute("aria-hidden");
}

function openHelpDialog() {
  elements.helpContent.innerHTML = ["habit", "mission", "todo"].map((key) => `<article>${renderGuideCopy(key)}</article>`).join("");
  elements.helpDialog.showModal();
}

function addDailyMissionInput() {
  const inputCount = elements.dailyMissionInputs.querySelectorAll("input").length;
  if (inputCount >= XP_RULES.missionMaxCount) return;
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 80;
  input.placeholder = inputCount === 0 ? "Missionを入力" : `Mission${["①", "②", "③"][inputCount]}`;
  input.setAttribute("aria-label", `Mission${inputCount + 1}`);
  input.autocomplete = "off";
  elements.dailyMissionInputs.appendChild(input);
  dailyMissionTargetInput = input;
  updateDailyMissionPrompt();
  if (inputCount > 0) input.focus();
}

function updateDailyMissionPrompt() {
  const inputs = [...elements.dailyMissionInputs.querySelectorAll("input")];
  elements.dailyMissionError.textContent = "";
  elements.dailyMissionAddButton.hidden = inputs.length >= XP_RULES.missionMaxCount;
  elements.dailyMissionHistoryOpenButton.disabled = state.missionHistory.length === 0;
  elements.dailyMissionSaveButton.disabled = !inputs.some((input) => input.value.trim());
}

function dismissDailyMissionPrompt() {
  state.missionPromptHandledDate = getLocalDateString();
  saveState();
  elements.dailyMissionDialog.close();
}

function saveDailyMissions(event) {
  event.preventDefault();
  const texts = [...elements.dailyMissionInputs.querySelectorAll("input")]
    .map((input) => input.value.trim())
    .filter(Boolean)
    .slice(0, XP_RULES.missionMaxCount - state.missions.length);
  if (texts.length === 0) return;
  const duplicate = findDuplicateMission(texts);
  if (duplicate) {
    elements.dailyMissionError.textContent = `「${duplicate}」は、すでに今日のMissionに登録されています。`;
    return;
  }
  texts.forEach((text) => state.missions.push(createMissionEntry(text)));
  rememberMissionTexts(texts);
  state.missionPromptHandledDate = getLocalDateString();
  missionCardExpanded = true;
  checkAndAwardAchievementBonus();
  saveState();
  renderAll();
  elements.dailyMissionDialog.close();
}

function getMissionKey(text) {
  return String(text || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("ja");
}

function findDuplicateMission(texts) {
  const keys = new Set(state.missions.map((mission) => getMissionKey(mission.text)));
  for (const text of texts) {
    const key = getMissionKey(text);
    if (keys.has(key)) return text;
    keys.add(key);
  }
  return null;
}

function rememberMissionTexts(texts) {
  [...texts].reverse().forEach((text) => {
    const trimmed = text.trim();
    const key = getMissionKey(trimmed);
    state.missionHistory = [
      trimmed,
      ...state.missionHistory.filter((entry) => getMissionKey(entry) !== key)
    ].slice(0, MISSION_HISTORY_MAX_COUNT);
  });
}

function openMissionHistoryDialog(context) {
  if (state.missionHistory.length === 0) {
    const message = "まだMission履歴がありません。";
    if (context === "daily") elements.dailyMissionError.textContent = message;
    else elements.missionError.textContent = message;
    return;
  }
  missionHistoryContext = context;
  missionHistoryExpanded = false;
  elements.missionHistoryError.textContent = "";
  renderMissionHistoryDialog();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  elements.missionHistoryDialog.showModal();
  elements.missionHistoryDialog.tabIndex = -1;
  elements.missionHistoryDialog.focus({ preventScroll: true });
  window.requestAnimationFrame(() => {
    if (elements.missionHistoryDialog.open) {
      elements.missionHistoryDialog.focus({ preventScroll: true });
    }
  });
}

function renderMissionHistoryDialog() {
  elements.missionHistoryList.innerHTML = "";
  const visibleHistory = missionHistoryExpanded
    ? state.missionHistory
    : state.missionHistory.slice(0, MISSION_HISTORY_PREVIEW_COUNT);
  visibleHistory.forEach((text) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.addEventListener("click", () => selectMissionFromHistory(text));
    elements.missionHistoryList.appendChild(button);
  });
  elements.missionHistoryToggleButton.hidden = state.missionHistory.length <= MISSION_HISTORY_PREVIEW_COUNT;
  elements.missionHistoryToggleButton.textContent = missionHistoryExpanded ? "閉じる" : "すべて見る";
}

function selectMissionFromHistory(text) {
  if (missionHistoryContext === "daily") {
    const inputs = [...elements.dailyMissionInputs.querySelectorAll("input")];
    const filledTexts = inputs.map((input) => input.value.trim()).filter(Boolean);
    if (findDuplicateMission([...filledTexts, text])) {
      elements.missionHistoryError.textContent = `「${text}」は、すでに今日のMissionに選ばれています。`;
      return;
    }
    let target = inputs.find((input) => !input.value.trim());
    if (!target && inputs.length < XP_RULES.missionMaxCount) {
      addDailyMissionInput();
      target = elements.dailyMissionInputs.querySelector("input:last-child");
    }
    if (!target) {
      elements.missionHistoryError.textContent = "Missionは3件まで登録できます。";
      return;
    }
    target.value = text;
    dailyMissionTargetInput = target;
    elements.dailyMissionError.textContent = "";
    updateDailyMissionPrompt();
    elements.missionHistoryDialog.close();
    target.focus();
    return;
  }

  if (state.missions.length >= XP_RULES.missionMaxCount) {
    elements.missionHistoryError.textContent = "Missionは3件まで登録できます。";
    return;
  }
  if (findDuplicateMission([text])) {
    elements.missionHistoryError.textContent = `「${text}」は、すでに今日のMissionに登録されています。`;
    return;
  }
  state.missions.push(createMissionEntry(text));
  rememberMissionTexts([text]);
  missionCardExpanded = true;
  checkAndAwardAchievementBonus();
  saveState();
  renderAll();
  elements.missionHistoryDialog.close();
}

function openGrowthGarden() {
  if (!GROWTH_GARDEN_ENABLED) return;
  window.location.hash = state.growthGarden.selectedTheme ? "garden" : "garden-theme";
}

function selectGardenTheme(themeId) {
  if (!GARDEN_THEMES[themeId] || state.growthGarden.selectedTheme) return;
  selectedGardenTheme = themeId;
  elements.themeOptions.forEach((option) => {
    const isSelected = option.dataset.theme === themeId;
    option.classList.toggle("selected", isSelected);
    option.setAttribute("aria-checked", String(isSelected));
  });
  elements.startGardenButton.disabled = false;
  elements.gardenSaveError.textContent = "";
}

function startGrowthGarden() {
  if (gardenStartPending || state.growthGarden.selectedTheme || !GARDEN_THEMES[selectedGardenTheme]) return;
  gardenStartPending = true;
  elements.startGardenButton.disabled = true;
  const now = new Date();
  state.growthGarden = {
    version: 1,
    selectedTheme: selectedGardenTheme,
    startedAt: now.toISOString(),
    startedDate: getLocalDateString(now),
    countedDates: [],
    lastCalculatedAt: now.toISOString()
  };
  try {
    saveState();
    window.location.hash = "garden";
  } catch (error) {
    state.growthGarden = createInitialGardenState();
    gardenStartPending = false;
    elements.startGardenButton.disabled = false;
    elements.gardenSaveError.textContent = "保存できませんでした。もう一度お試しください。";
  }
}

function renderAppRoute() {
  const themeIsValid = Boolean(GARDEN_THEMES[state.growthGarden.selectedTheme]);
  let route = window.location.hash.replace("#", "");
  if (!GROWTH_GARDEN_ENABLED && new Set(["garden", "garden-theme"]).has(route)) {
    route = "home";
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  }
  if (route === "garden" && !themeIsValid) route = "garden-theme";
  if (route === "garden-theme" && themeIsValid) route = "garden";
  if (!new Set(["garden", "garden-theme"]).has(route)) route = "home";

  elements.homeView.hidden = route !== "home";
  elements.themeView.hidden = route !== "garden-theme";
  elements.gardenView.hidden = route !== "garden";
  document.body.classList.toggle("garden-mode", route !== "home");
  if (route === "garden-theme") renderThemeSelection();
  if (route === "garden") renderGardenScreen();
  window.scrollTo(0, 0);
}

function renderThemeSelection() {
  selectedGardenTheme = null;
  gardenStartPending = false;
  elements.themeOptions.forEach((option) => {
    option.classList.remove("selected");
    option.setAttribute("aria-checked", "false");
  });
  elements.startGardenButton.disabled = true;
  elements.gardenSaveError.textContent = "";
}

function getGardenStage(completedDays) {
  if (completedDays >= 365) return 7;
  if (completedDays >= 180) return 6;
  if (completedDays >= 90) return 5;
  if (completedDays >= 45) return 4;
  if (completedDays >= 21) return 3;
  if (completedDays >= 7) return 2;
  return 1;
}

function getGardenGrowthProgress(completedDays) {
  const days = Math.max(0, Number(completedDays) || 0);
  const milestones = [0, 7, 21, 45, 90, 180, 365];
  const opacity = [0, 0.08, 0.18, 0.32, 0.5, 0.72, 1];
  for (let index = 1; index < milestones.length; index += 1) {
    if (days <= milestones[index]) {
      const ratio = (days - milestones[index - 1]) / (milestones[index] - milestones[index - 1]);
      return opacity[index - 1] + (opacity[index] - opacity[index - 1]) * ratio;
    }
  }
  return 1;
}

function renderGardenScreen() {
  const themeId = state.growthGarden.selectedTheme;
  const theme = GARDEN_THEMES[themeId];
  if (!theme) {
    window.location.hash = "garden-theme";
    return;
  }
  const stage = getGardenStage(state.habit.totalCompletedDays);
  const growthOpacity = getGardenGrowthProgress(state.habit.totalCompletedDays);
  const stageLabels = [
    "はじまりの庭",
    "小さな芽吹き",
    "緑が広がる庭",
    "花の気配",
    "木陰が生まれた庭",
    "灯りのある庭",
    "気付いたら、豊かな庭"
  ];
  const stageMessages = [
    "まだ小さな景色も、\n今日の一歩から始まります。",
    "土のそばに、\n新しい緑が見えはじめました。",
    "少しずつ、庭に\nやわらかな緑が広がっています。",
    "積み重ねのそばに、\n小さな花が咲きはじめました。",
    "育った木が、\n静かな木陰をつくっています。",
    "帰ってこられる場所に、\nあたたかな灯りがともりました。",
    "毎日の積み重ねが、\nあなただけの景色になりました。"
  ];
  elements.gardenThemeLabel.textContent = theme.label;
  elements.gardenHabitThemeLabel.textContent = HABIT_THEMES[state.habit.theme].label;
  elements.gardenStageLabel.textContent = stageLabels[stage - 1];
  elements.gardenHabitDays.textContent = `${state.habit.totalCompletedDays}日`;
  elements.gardenLandscape.dataset.theme = themeId;
  elements.gardenLandscape.dataset.habitTheme = state.habit.theme;
  elements.gardenLandscape.querySelector(".garden-scene").dataset.stage = String(stage);
  elements.gardenLandscape.style.setProperty("--garden-growth", String(growthOpacity));
  elements.gardenMessage.innerHTML = stageMessages[stage - 1].replace("\n", "<br>");
  const matureImage = themeId === "challenge"
    ? "assets/garden/scenes/garden-mature-nara.webp"
    : "assets/garden/scenes/garden-mature.webp";
  if (!elements.gardenTreeImage.getAttribute("src").endsWith(matureImage)) {
    elements.gardenTreeImage.src = matureImage;
  }
  elements.gardenTreeImage.alt = `${state.habit.totalCompletedDays}日の積み重ねが映る、${theme.treeLabel}の${stageLabels[stage - 1]}`;
  const completedMissions = state.missions.filter((mission) => mission.completed).length;
  const completedTodos = getTodayTasks().filter((task) => task.completed).length;
  elements.gardenFlowers.forEach((flower, index) => flower.classList.toggle("visible", index < completedMissions));
  elements.gardenPathStones.forEach((stone, index) => stone.classList.toggle("visible", index < completedTodos));
  elements.gardenBird.classList.toggle("visible", state.habit.totalCompletedDays >= 45);
  elements.gardenButterfly.classList.toggle("visible", state.habit.totalCompletedDays >= 90);
  elements.gardenImageFallback.hidden = true;
  elements.gardenBaseImage.hidden = false;
  elements.gardenTreeImage.hidden = false;
}

function syncGardenHabitDate(isCompleted) {
  const garden = state.growthGarden;
  if (!GARDEN_THEMES[garden.selectedTheme] || !garden.startedDate) return;
  const today = getLocalDateString();
  if (today < garden.startedDate) return;
  const dates = new Set(garden.countedDates);
  if (isCompleted) dates.add(today);
  else dates.delete(today);
  garden.countedDates = [...dates].sort();
  garden.lastCalculatedAt = new Date().toISOString();
}

function showGardenImageFallback() {
  elements.gardenBaseImage.hidden = true;
  elements.gardenTreeImage.hidden = true;
  elements.gardenImageFallback.hidden = false;
}

function hideGardenImageFallback() {
  if (
    !elements.gardenBaseImage.complete || elements.gardenBaseImage.naturalWidth === 0 ||
    !elements.gardenTreeImage.complete || elements.gardenTreeImage.naturalWidth === 0
  ) return;
  elements.gardenBaseImage.hidden = false;
  elements.gardenTreeImage.hidden = false;
  elements.gardenImageFallback.hidden = true;
}

function isMissionComplete() {
  return state.missions.length > 0 &&
    state.missions.every((mission) => mission.completed);
}

function getTodayTasks() {
  return state.tasks.filter((task) => !isFutureTask(task));
}

function isTodoComplete() {
  const todayTasks = getTodayTasks();
  return todayTasks.length > 0 && todayTasks.every((task) => task.completed);
}

function canCollapseTodo() {
  return getTodayTasks().length === 0 || isTodoComplete();
}

function toggleCard(type) {
  if (type === "habit") {
    if (!state.habit.completedToday) return;
    habitCardExpanded = !habitCardExpanded;
  } else if (type === "mission") {
    if (!isMissionComplete()) return;
    missionCardExpanded = !missionCardExpanded;
  } else {
    if (!canCollapseTodo()) return;
    todoCardExpanded = !todoCardExpanded;
    if (!todoCardExpanded) elements.futureTodoDetails.open = false;
  }
  renderCollapsibleCards();
}

function renderCollapsibleCards() {
  elements.habitCard.classList.toggle("complete", Boolean(state.habit.name && state.habit.completedToday));
  elements.missionCard.classList.toggle("complete", isMissionComplete());
  elements.todoCard.classList.toggle("complete", canCollapseTodo());
  elements.habitCardBody.hidden = !habitCardExpanded;
  elements.habitCollapseButton.setAttribute("aria-expanded", String(habitCardExpanded));
  elements.habitCollapseButton.disabled = !state.habit.completedToday;
  elements.habitCard.classList.toggle("collapsed", !habitCardExpanded);
  elements.missionCardBody.hidden = !missionCardExpanded;
  elements.missionCollapseButton.setAttribute("aria-expanded", String(missionCardExpanded));
  elements.missionCollapseButton.disabled = !isMissionComplete();
  elements.missionCard.classList.toggle("collapsed", !missionCardExpanded);
  elements.todoCardBody.hidden = !todoCardExpanded;
  elements.todoCollapseButton.setAttribute("aria-expanded", String(todoCardExpanded));
  elements.todoCollapseButton.disabled = !canCollapseTodo();
  elements.todoCard.classList.toggle("collapsed", !todoCardExpanded);
  elements.todoCard.classList.toggle("empty-todo", getTodayTasks().length === 0);
}

function addPoints(points) {
  const previousLevel = Math.floor(state.totalPoints / XP_RULES.levelThreshold);
  state.totalPoints += points;
  levelUpAnimationPending =
    levelUpAnimationPending ||
    Math.floor(state.totalPoints / XP_RULES.levelThreshold) > previousLevel;
}

function removePoints(points) {
  state.totalPoints = Math.max(0, state.totalPoints - Math.max(0, points));
}

function saveHabitName(event) {
  event.preventDefault();
  const name = elements.habitInput.value.trim();

  if (!name) {
    elements.habitInput.focus();
    return;
  }

  registerHabit(name);
}

function registerHabit(name) {
  state.habit.name = name;
  state.habit.theme = HABIT_THEMES[elements.habitThemeSelect.value]
    ? elements.habitThemeSelect.value
    : "balance";
  state.habit.startedDate = getLocalDateString();
  state.habit.restartDate = null;
  state.habit.streak = 0;
  state.habit.lastCompletedDate = null;
  state.habit.completionBaseStreak = null;
  state.habit.completionBaseDate = null;
  elements.habitInput.value = "";
  saveState();
  renderAll();
}

function openHabitRegistrationDialog() {
  if (state.habit.name) return;
  editContext = { type: "habit-create", id: null };
  elements.editDialogTitle.textContent = "習慣を登録";
  elements.editSubmitButton.textContent = "登録";
  elements.editInput.maxLength = 50;
  elements.editInput.placeholder = "習慣を入力";
  elements.editInput.value = "";
  showInputSheet(elements.editDialog, elements.editInput);
}

function openHabitThemeDialog() {
  elements.habitMenu.open = false;
  elements.habitThemeDialogSelect.value = state.habit.theme;
  elements.habitThemeDialog.showModal();
  elements.habitThemeDialogSelect.focus();
}

function saveHabitTheme(event) {
  event.preventDefault();
  const theme = elements.habitThemeDialogSelect.value;
  if (!HABIT_THEMES[theme]) return;
  state.habit.theme = theme;
  saveState();
  renderAll();
  elements.habitThemeDialog.close();
}

function openQuickAdd(type) {
  if (type !== "task") return;
  elements.taskInput.value = "";
  elements.taskError.textContent = "";
  showInputSheet(elements.taskAddDialog, elements.taskInput);
}

function closeQuickAdd(type) {
  if (type !== "task") return;
  elements.taskInput.value = "";
  elements.taskError.textContent = "";
  elements.taskInput.blur();
  if (elements.taskAddDialog.open) elements.taskAddDialog.close();
}

function openMissionAddDialog() {
  if (state.missions.length >= XP_RULES.missionMaxCount) {
    elements.missionError.textContent = "Missionは3件まで登録できます。";
    return;
  }
  elements.missionInput.value = "";
  elements.missionAddError.textContent = "";
  showInputSheet(elements.missionAddDialog, elements.missionInput);
}

function closeMissionAddDialog() {
  elements.missionInput.value = "";
  elements.missionAddError.textContent = "";
  elements.missionAddDialog.close();
}

function closeOtherMenus(event) {
  if (!event.target.matches("details.action-menu") || !event.target.open) return;
  document.querySelectorAll("details.action-menu[open]").forEach((menu) => {
    if (menu !== event.target) menu.open = false;
  });
}

function closeMenusFromOutside(event) {
  if (event.target.closest("details.action-menu")) return;
  document.querySelectorAll("details.action-menu[open]").forEach((menu) => {
    menu.open = false;
  });
}

function openEditDialog(type, id = null) {
  const item = type === "habit-rename"
    ? state.habit
    : state[type === "mission" ? "missions" : "tasks"].find((entry) => entry.id === id);
  if (!item) return;
  editContext = { type, id };
  elements.editSubmitButton.textContent = "保存";
  elements.editInput.placeholder = "";
  elements.editDialogTitle.textContent =
    type === "habit-rename" ? "名前を変更" : type === "mission" ? "Missionを編集" : "Todoを編集";
  elements.editInput.maxLength = type === "habit-rename" ? 50 : type === "mission" ? 80 : 100;
  elements.editInput.value = type === "habit-rename" ? item.name : item.text;
  document.querySelectorAll("details.action-menu[open]").forEach((menu) => { menu.open = false; });
  showInputSheet(elements.editDialog, elements.editInput, true);
}

function openHabitChangeDialog() {
  editContext = { type: "habit-change", id: null };
  elements.editDialogTitle.textContent = "習慣を変更";
  elements.editSubmitButton.textContent = "変更";
  elements.editInput.maxLength = 50;
  elements.editInput.placeholder = "新しい習慣を入力";
  elements.editInput.value = "";
  elements.habitMenu.open = false;
  showInputSheet(elements.editDialog, elements.editInput);
}

function showHabitConfirmation(action) {
  pendingHabitAction = action;
  const isChange = action.type === "change";
  elements.habitConfirmTitle.textContent = isChange ? "習慣を変更しますか？" : "Habitを削除しますか？";
  elements.habitConfirmMessage.textContent = isChange
    ? "現在のHabitは終了し、新しいHabitを開始します。"
    : "現在のHabitは終了します。3日以上続けた記録は残ります。";
  elements.habitConfirmSubmitButton.textContent = isChange ? "変更する" : "削除する";
  elements.habitConfirmSubmitButton.classList.toggle("danger-confirm", !isChange);
  elements.habitConfirmSubmitButton.disabled = false;
  elements.habitConfirmDialog.showModal();
}

function openHabitChangeConfirmation(name) {
  elements.editDialog.close();
  showHabitConfirmation({ type: "change", name });
}

function openHabitDeleteConfirmation() {
  if (!state.habit.name) return;
  elements.habitMenu.open = false;
  showHabitConfirmation({ type: "delete" });
}

function closeHabitConfirmation() {
  if (habitActionInProgress) return;
  pendingHabitAction = null;
  elements.habitConfirmDialog.close();
}

function confirmHabitAction() {
  if (!pendingHabitAction || habitActionInProgress) return;
  habitActionInProgress = true;
  elements.habitConfirmSubmitButton.disabled = true;
  const action = pendingHabitAction;
  pendingHabitAction = null;
  if (action.type === "change") {
    changeHabit(action.name);
    saveState();
    renderAll();
  } else if (action.type === "delete") {
    deleteHabit();
  }
  elements.habitConfirmDialog.close();
  habitActionInProgress = false;
}

function changeHabit(name) {
  finalizeHabitPeriod();
  finalizeDailyAchievementXp();
  state.habit.name = name;
  state.habit.completedToday = false;
  state.habit.streak = 0;
  state.habit.lastCompletedDate = null;
  state.habit.startedDate = getLocalDateString();
  state.habit.restartDate = null;
  state.habit.completionBaseStreak = null;
  state.habit.completionBaseDate = null;
  habitCardExpanded = true;
  checkAndAwardAchievementBonus();
}

function saveEditedItem(event) {
  event.preventDefault();
  const value = elements.editInput.value.trim();
  if (!value || !editContext) return;
  if (editContext.type === "habit-create") {
    registerHabit(value);
    elements.editDialog.close();
    return;
  } else if (editContext.type === "habit-rename") {
    state.habit.name = value;
  } else if (editContext.type === "habit-change") {
    openHabitChangeConfirmation(value);
    return;
  } else {
    const collection = editContext.type === "mission" ? state.missions : state.tasks;
    const item = collection.find((entry) => entry.id === editContext.id);
    if (!item) return;
    item.text = value;
  }
  saveState();
  elements.editDialog.close();
  renderAll();
}

function openScheduleDialog(id) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task) return;
  scheduleTaskId = id;
  elements.scheduleDialogTitle.textContent = task.visibleFrom
    ? "表示日を変更"
    : "あとで表示";
  const today = getLocalDateString();
  elements.scheduleDateInput.min = today;
  elements.scheduleDateInput.value = task.visibleFrom || today;
  document.querySelectorAll("details.action-menu[open]").forEach((menu) => { menu.open = false; });
  elements.scheduleDialog.showModal();
}

function scheduleTaskByDays(days) {
  const today = getLocalDateString();
  applyTaskSchedule(days === 0 ? null : addDaysToDateString(today, days));
}

function scheduleTaskByDate(event) {
  event.preventDefault();
  const today = getLocalDateString();
  const selectedDate = elements.scheduleDateInput.value;
  if (!selectedDate) return;
  applyTaskSchedule(selectedDate <= today ? null : selectedDate);
}

function applyTaskSchedule(visibleFrom) {
  const taskIndex = state.tasks.findIndex((item) => item.id === scheduleTaskId);
  if (taskIndex < 0) return;
  const task = state.tasks[taskIndex];

  if (task.completed) {
    removePoints(task.xpAwarded);
    if (task.xpAwarded > 0) {
      state.daily.todoXpCount = Math.max(0, state.daily.todoXpCount - 1);
    }
    task.completed = false;
    task.pointAwarded = false;
    task.xpAwarded = 0;
    task.completedDate = null;
  }

  task.visibleFrom = visibleFrom;
  if (!visibleFrom) todoCardExpanded = true;
  state.tasks.splice(taskIndex, 1);
  state.tasks.push(task);
  elements.scheduleDialog.close();
  saveState();
  renderAll();
}

function isFutureTask(task, today = getLocalDateString()) {
  return Boolean(task.visibleFrom && task.visibleFrom > today);
}

function deleteHabit() {
  finalizeHabitPeriod();
  finalizeDailyAchievementXp();
  const habitTotals = {
    pointAwardDates: [...state.habit.pointAwardDates],
    totalCompletedDays: state.habit.totalCompletedDays
  };
  state.habit = { ...createInitialState().habit, ...habitTotals };
  habitCardExpanded = true;
  elements.habitMenu.open = false;
  checkAndAwardAchievementBonus();
  saveState();
  renderAll();
}

function vibrateOnCompletion() {
  try {
    if (typeof navigator.vibrate === "function") navigator.vibrate(40);
  } catch (error) {
    // 振動非対応・制限中でも完了処理は継続します。
  }
}

function toggleHabit() {
  const today = getLocalDateString();
  const previousPoints = state.totalPoints;
  state.habit.completedToday = elements.habitCheckbox.checked;

  if (state.habit.completedToday) {
    vibrateOnCompletion();
    state.habit.completionBaseStreak = state.habit.streak;
    state.habit.completionBaseDate = state.habit.lastCompletedDate;
    updateHabitStreak(today);

    if (!state.habit.pointAwardDates.includes(today)) {
      state.habit.pointAwardDates.push(today);
      state.habit.totalCompletedDays += 1;
      addPoints(XP_RULES.habit);
    }
  } else {
    const pointDateIndex = state.habit.pointAwardDates.indexOf(today);
    if (pointDateIndex >= 0) {
      state.habit.pointAwardDates.splice(pointDateIndex, 1);
      state.habit.totalCompletedDays = Math.max(0, state.habit.totalCompletedDays - 1);
      removePoints(XP_RULES.habit);
    }
    const hasCompletionBase = state.habit.completionBaseStreak !== null;
    const baseStreak = Number(state.habit.completionBaseStreak);
    if (hasCompletionBase && Number.isFinite(baseStreak)) {
      state.habit.streak = Math.max(0, baseStreak);
      state.habit.lastCompletedDate = state.habit.completionBaseDate || null;
    } else if (state.habit.lastCompletedDate === today) {
      state.habit.streak = Math.max(0, state.habit.streak - 1);
      state.habit.lastCompletedDate = state.habit.streak > 0 ? getPreviousDateString(today) : null;
    }
    state.habit.completionBaseStreak = null;
    state.habit.completionBaseDate = null;
  }

  checkAndAwardAchievementBonus();
  if (state.habit.completedToday) {
    queueXpAnimation("habit", null, state.totalPoints - previousPoints);
  }
  if (!state.habit.completedToday) habitCardExpanded = true;
  syncGardenHabitDate(state.habit.completedToday);
  saveState();
  renderAll();
}

function updateHabitStreak(today) {
  if (state.habit.lastCompletedDate === today) {
    return;
  }

  const yesterday = getPreviousDateString(today);
  state.habit.streak =
    state.habit.lastCompletedDate === yesterday ? state.habit.streak + 1 : 1;
  state.habit.lastCompletedDate = today;
}

function addMission(event) {
  event.preventDefault();
  const text = elements.missionInput.value.trim();

  if (!text) {
    elements.missionAddError.textContent = "Missionを入力してください。";
    return;
  }

  if (state.missions.length >= XP_RULES.missionMaxCount) {
    elements.missionAddError.textContent = "Missionは3件まで登録できます。";
    return;
  }

  if (findDuplicateMission([text])) {
    elements.missionAddError.textContent = `「${text}」は、すでに今日のMissionに登録されています。`;
    return;
  }

  state.missions.push(createMissionEntry(text));
  rememberMissionTexts([text]);
  missionCardExpanded = true;
  checkAndAwardAchievementBonus();
  elements.missionError.textContent = "";
  closeMissionAddDialog();
  saveState();
  renderAll();
}

function createMissionEntry(text) {
  return {
    id: createId(),
    text,
    completed: false,
    pointAwarded: false,
    xpAwarded: 0
  };
}

function toggleMission(id) {
  const mission = state.missions.find((item) => item.id === id);
  if (!mission) return;

  const previousPoints = state.totalPoints;
  mission.completed = !mission.completed;
  if (mission.completed) {
    vibrateOnCompletion();
    if (!mission.pointAwarded) {
      if (state.daily.missionXpCount < XP_RULES.missionMaxCount) {
        const missionXp = XP_RULES.mission;
        addPoints(missionXp);
        state.daily.missionXpCount += 1;
        mission.xpAwarded = missionXp;
      }
      mission.pointAwarded = true;
    }
  } else if (mission.pointAwarded) {
    removePoints(mission.xpAwarded);
    if (mission.xpAwarded > 0) {
      state.daily.missionXpCount = Math.max(0, state.daily.missionXpCount - 1);
    }
    mission.pointAwarded = false;
    mission.xpAwarded = 0;
  }
  checkAndAwardMissionThreeBonus();
  checkAndAwardAchievementBonus();
  if (mission.completed) {
    queueXpAnimation("mission", id, state.totalPoints - previousPoints);
  }
  if (!isMissionComplete()) missionCardExpanded = true;
  saveState();
  renderAll();
}

function deleteMission(id) {
  const mission = state.missions.find((item) => item.id === id);
  if (mission?.xpAwarded > 0) {
    removePoints(mission.xpAwarded);
    state.daily.missionXpCount = Math.max(0, state.daily.missionXpCount - 1);
  }
  state.missions = state.missions.filter((mission) => mission.id !== id);
  missionCardExpanded = true;
  checkAndAwardMissionThreeBonus();
  checkAndAwardAchievementBonus();
  saveState();
  renderAll();
}

function addTask(event) {
  event.preventDefault();
  const text = elements.taskInput.value.trim();

  if (!text) {
    elements.taskError.textContent = "タスクを入力してください。";
    return;
  }

  state.tasks.push(createTaskEntry(text));
  todoCardExpanded = true;
  elements.taskError.textContent = "";
  closeQuickAdd("task");
  saveState();
  renderAll();
}

function createTaskEntry(text) {
  return {
    id: createId(),
    text,
    completed: false,
    pointAwarded: false,
    xpAwarded: 0,
    completedDate: null,
    visibleFrom: null
  };
}

function toggleTask(id) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task) return;

  const previousPoints = state.totalPoints;
  task.completed = !task.completed;
  if (task.completed) vibrateOnCompletion();

  if (task.completed && !task.pointAwarded) {
    if (state.daily.todoXpCount < XP_RULES.todoMaxCount) {
      addPoints(XP_RULES.todo);
      state.daily.todoXpCount += 1;
      task.xpAwarded = XP_RULES.todo;
    }
    task.pointAwarded = true;
    task.completedDate = getLocalDateString();
  } else if (!task.completed && task.pointAwarded) {
    removePoints(task.xpAwarded);
    if (task.xpAwarded > 0) {
      state.daily.todoXpCount = Math.max(0, state.daily.todoXpCount - 1);
    }
    task.pointAwarded = false;
    task.xpAwarded = 0;
    task.completedDate = null;
  }

  if (task.completed) {
    queueXpAnimation("task", id, state.totalPoints - previousPoints);
  }
  if (!isTodoComplete()) todoCardExpanded = true;
  saveState();
  renderAll();
}

function deleteTask(id) {
  const task = state.tasks.find((item) => item.id === id);
  if (task?.xpAwarded > 0) {
    removePoints(task.xpAwarded);
    state.daily.todoXpCount = Math.max(0, state.daily.todoXpCount - 1);
  }
  state.tasks = state.tasks.filter((task) => task.id !== id);
  if (!isTodoComplete()) todoCardExpanded = true;
  saveState();
  renderAll();
}

function queueXpAnimation(type, id, amount) {
  pendingXpAnimation = amount > 0 ? { type, id, amount } : null;
}

function checkAndAwardAchievementBonus() {
  const isComplete = Boolean(
    state.habit.name &&
    state.habit.completedToday &&
    isMissionComplete()
  );

  if (isComplete && !state.daily.achievementBonusAwarded) {
    addPoints(XP_RULES.completionBonus);
    state.daily.achievementBonusAwarded = true;
    state.daily.completionBonusXp = XP_RULES.completionBonus;
  } else if (!isComplete && state.daily.achievementBonusAwarded && !state.daily.achievementBonusFinalized) {
    removePoints(state.daily.completionBonusXp);
    state.daily.achievementBonusAwarded = false;
    state.daily.completionBonusXp = 0;
  }
}

function checkAndAwardMissionThreeBonus() {
  const isComplete = state.missions.length === XP_RULES.missionMaxCount &&
    state.missions.every((mission) => mission.completed);

  if (isComplete && !state.daily.missionThreeBonusAwarded) {
    addPoints(XP_RULES.missionThreeBonus);
    state.daily.missionThreeBonusAwarded = true;
  } else if (!isComplete && state.daily.missionThreeBonusAwarded) {
    removePoints(XP_RULES.missionThreeBonus);
    state.daily.missionThreeBonusAwarded = false;
  }
}

function renderAll() {
  renderCurrentDate();
  renderLevel();
  renderHabit();
  renderMissions();
  renderTasks();
  renderFutureTasks();
  renderCollapsibleCards();
  renderLevelUpAnimation();
  renderXpAnimation();
}

function renderCurrentDate() {
  const now = new Date();
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
  elements.currentDate.textContent =
    `${now.getMonth() + 1}月${now.getDate()}日（${weekdays[now.getDay()]}）`;
}

function renderLevel() {
  const level = Math.floor(state.totalPoints / XP_RULES.levelThreshold) + 1;
  const currentLevelPoints = state.totalPoints % XP_RULES.levelThreshold;
  const remainingPoints = XP_RULES.levelThreshold - currentLevelPoints;
  const percentage = (currentLevelPoints / XP_RULES.levelThreshold) * 100;

  elements.levelText.textContent = `Lv.${level}`;
  elements.pointText.textContent = `${currentLevelPoints} / ${XP_RULES.levelThreshold}XP`;
  elements.levelRemainingText.textContent = `あと${remainingPoints}XPでLevel Up`;
  elements.totalPointText.textContent = `累計 ${state.totalPoints}XP`;
  elements.totalHabitDays.textContent = `累計${state.habit.totalCompletedDays}日`;
  setProgress(elements.levelProgress, percentage);
}

function setProgress(element, percentage) {
  element.style.width = `${percentage}%`;
  element.parentElement.setAttribute("aria-valuenow", String(percentage));
  element.parentElement.setAttribute("aria-valuemin", "0");
  element.parentElement.setAttribute("aria-valuemax", "100");
}

function renderHabit() {
  const hasHabit = Boolean(state.habit.name);
  elements.habitName.textContent = hasHabit
    ? state.habit.name
    : "習慣を登録してください";
  elements.habitCollapsedName.textContent = hasHabit ? state.habit.name : "";
  elements.habitCheckbox.disabled = !hasHabit;
  elements.habitCheckbox.checked = hasHabit && state.habit.completedToday;
  elements.habitCheckLabel.classList.toggle("empty-row", !hasHabit);
  elements.habitCheckLabel.classList.toggle(
    "completed",
    hasHabit && state.habit.completedToday
  );
  const today = getLocalDateString();
  const missingDays = getMissingHabitDayCount();
  const expectedStreakDay = state.habit.lastCompletedDate === getPreviousDateString(today)
    ? state.habit.streak + 1
    : 0;
  const streakText = state.habit.completedToday
    ? state.habit.streak <= 1
      ? "初日達成 🌱"
      : `継続 ${state.habit.streak}日目 完了`
    : missingDays > 0
      ? "記録を確認中"
      : expectedStreakDay >= 2
        ? `継続 ${expectedStreakDay}日目 🔥`
        : "今日からスタート 🌱";
  elements.habitStreak.textContent = streakText;
  elements.habitCollapsedStreak.textContent = hasHabit && state.habit.completedToday
    ? state.habit.streak <= 1
      ? "初日達成 🌱"
      : `継続 ${state.habit.streak}日目 完了`
    : "";
  elements.habitForm.hidden = true;
  elements.habitRegisterButton.hidden = hasHabit;
  elements.habitCheckLabel.hidden = !hasHabit;
  elements.habitThemeSelect.value = state.habit.theme;
  elements.habitMenu.hidden = !hasHabit;
}

function renderMissions() {
  elements.missionList.innerHTML = "";
  const completedCount = state.missions.filter((mission) => mission.completed).length;
  elements.missionCount.textContent = isMissionComplete()
    ? "すべて完了"
    : `${completedCount}件完了`;
  const isFull = state.missions.length >= XP_RULES.missionMaxCount;
  elements.missionEntryActions.hidden = isFull;
  elements.missionHistoryOpenButton.disabled = state.missionHistory.length === 0;
  elements.missionHistoryOpenButton.setAttribute(
    "aria-label",
    state.missionHistory.length === 0 ? "履歴から追加（履歴はまだありません）" : "履歴から追加"
  );

  const sortedMissions = [...state.missions].sort(
    (first, second) => Number(first.completed) - Number(second.completed)
  );

  sortedMissions.forEach((mission) => {
    elements.missionList.appendChild(
      createListItem(mission, toggleMission, deleteMission)
    );
  });
}

function renderTasks() {
  elements.taskList.innerHTML = "";
  const todayTasks = getTodayTasks();
  const sortedTasks = [...todayTasks].sort(
    (first, second) => Number(first.completed) - Number(second.completed)
  );

  sortedTasks.forEach((task) => {
    elements.taskList.appendChild(createListItem(task, toggleTask, deleteTask));
  });

  const incompleteCount = todayTasks.filter((task) => !task.completed).length;
  elements.taskCount.textContent = todayTasks.length === 0
    ? "0件"
    : isTodoComplete() ? "すべて完了" : `未完了${incompleteCount}件`;
}

function renderFutureTasks() {
  const futureTasks = state.tasks
    .filter((task) => isFutureTask(task))
    .sort((first, second) => first.visibleFrom.localeCompare(second.visibleFrom));
  elements.futureTodoCount.textContent = String(futureTasks.length);
  elements.futureTodoGroups.innerHTML = "";

  if (futureTasks.length === 0) {
    const empty = document.createElement("p");
    empty.className = "future-empty";
    empty.textContent = "あとで表示するTodoはありません";
    elements.futureTodoGroups.appendChild(empty);
    return;
  }

  const groups = new Map();
  futureTasks.forEach((task) => {
    if (!groups.has(task.visibleFrom)) groups.set(task.visibleFrom, []);
    groups.get(task.visibleFrom).push(task);
  });

  groups.forEach((tasks, date) => {
    const group = document.createElement("section");
    group.className = "future-date-group";
    const heading = document.createElement("h3");
    heading.textContent = formatDisplayDate(date);
    const list = document.createElement("ul");
    list.className = "future-list";
    tasks.forEach((task) => list.appendChild(createFutureListItem(task)));
    group.append(heading, list);
    elements.futureTodoGroups.appendChild(group);
  });
}

function createListItem(item, onToggle, onDelete) {
  const listItem = document.createElement("li");
  listItem.className = `item-row${item.completed ? " completed" : ""}`;
  listItem.dataset.itemId = item.id;

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = item.completed;
  checkbox.setAttribute("aria-label", `${item.text}を完了`);
  checkbox.addEventListener("change", () => onToggle(item.id));

  const text = document.createElement("span");
  text.className = "item-text";
  text.textContent = item.text;

  const menu = document.createElement("details");
  menu.className = "action-menu item-action-menu";

  const summary = document.createElement("summary");
  summary.textContent = "•••";
  summary.setAttribute("aria-label", `${item.text}の操作`);

  const panel = document.createElement("div");
  panel.className = "action-menu-panel";

  const editButton = document.createElement("button");
  editButton.type = "button";
  editButton.textContent = "編集";
  editButton.addEventListener("click", () => {
    const type = onToggle === toggleMission ? "mission" : "task";
    openEditDialog(type, item.id);
  });

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "danger-action";
  deleteButton.textContent = "削除";
  deleteButton.addEventListener("click", () => onDelete(item.id));

  panel.prepend(editButton);
  panel.appendChild(deleteButton);
  menu.append(summary, panel);
  const actions = document.createElement("span");
  actions.className = "item-actions";
  if (onToggle === toggleTask) {
    const scheduleButton = document.createElement("button");
    scheduleButton.type = "button";
    scheduleButton.className = "icon-button calendar-button";
    scheduleButton.setAttribute("aria-label", `${item.text}をあとで表示`);
    scheduleButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"/></svg>';
    scheduleButton.addEventListener("click", () => openScheduleDialog(item.id));
    actions.appendChild(scheduleButton);
  }
  actions.appendChild(menu);
  listItem.append(checkbox, text, actions);
  return listItem;
}

function createFutureListItem(task) {
  const listItem = document.createElement("li");
  listItem.className = "future-item";
  listItem.dataset.itemId = task.id;

  const text = document.createElement("span");
  text.className = "item-text";
  text.textContent = task.text;

  const menu = document.createElement("details");
  menu.className = "action-menu item-action-menu";
  const summary = document.createElement("summary");
  summary.textContent = "•••";
  summary.setAttribute("aria-label", `${task.text}の操作`);
  const panel = document.createElement("div");
  panel.className = "action-menu-panel";

  const editButton = document.createElement("button");
  editButton.type = "button";
  editButton.textContent = "編集";
  editButton.addEventListener("click", () => openEditDialog("task", task.id));
  const scheduleButton = document.createElement("button");
  scheduleButton.type = "button";
  scheduleButton.textContent = "表示日の変更";
  scheduleButton.addEventListener("click", () => openScheduleDialog(task.id));
  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "danger-action";
  deleteButton.textContent = "削除";
  deleteButton.addEventListener("click", () => deleteTask(task.id));

  panel.append(editButton, scheduleButton, deleteButton);
  menu.append(summary, panel);
  listItem.append(text, menu);
  return listItem;
}

function renderLevelUpAnimation() {
  if (!levelUpAnimationPending) return;
  levelUpAnimationPending = false;
  elements.levelCard.classList.remove("level-up");
  elements.levelUpNotice.classList.remove("show");
  requestAnimationFrame(() => {
    elements.levelCard.classList.add("level-up");
    elements.levelUpNotice.classList.add("show");
    window.setTimeout(() => {
      elements.levelCard.classList.remove("level-up");
      elements.levelUpNotice.classList.remove("show");
    }, 1200);
  });
}

function renderXpAnimation() {
  if (!pendingXpAnimation) return;
  const { type, id, amount } = pendingXpAnimation;
  pendingXpAnimation = null;
  const target = type === "habit"
    ? (habitCardExpanded ? elements.habitCheckLabel : elements.habitCard)
    : type === "mission" && !missionCardExpanded
        ? elements.missionCard
      : document.querySelector(
        `${type === "mission" ? "#missionList" : "#taskList"} [data-item-id="${CSS.escape(id)}"]`
      );
  if (!target) return;
  const reward = document.createElement("span");
  reward.className = "xp-reward";
  reward.textContent = `+${amount}XP`;
  target.appendChild(reward);
  reward.addEventListener("animationend", () => reward.remove(), { once: true });
  window.setTimeout(() => reward.remove(), 1200);
}
