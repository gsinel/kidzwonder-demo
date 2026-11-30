import { AspectMode, PersistentCall, QControllerData, RGBA, SceneGraph, SceneNode } from '../types';

export interface LogEntry {
  id: number;
  time: string;
  message: string;
  kind: 'info' | 'audio' | 'score' | 'nav' | 'warn';
}

export interface PageScoreState {
  pageGoId: string;
  pageName: string;
  disableScore: boolean;
  modules: Record<string, number>;
  pageScore: number;
  hasUserActivity: boolean;
}

export interface RuntimeState {
  aspectMode: AspectMode;
  activeCanvasGoId: string | null;
  activeQControllerPid: string | null;
  activeMap: Record<string, boolean>;
  imageColorOverrides: Record<string, RGBA>;
  textColorOverrides: Record<string, RGBA>;
  textOverrides: Record<string, string>;
  toggleValues: Record<string, boolean>;
  dropdownValues: Record<string, number>;
  inputValues: Record<string, string>;
  sliderValues: Record<string, number>;
  /** myDragDrop_item goId -> current parent goId (either home parent or a slot goId) */
  dragParents: Record<string, string>;
  /** myDragDrop_item goId -> original home parent goId */
  dragHomeParents: Record<string, string>;
  /** myConnection_child goId -> connected parent goId */
  connections: Record<string, string>;
  /** myConnection_child goId -> line color override (e.g. green/red on check) */
  connectionColors: Record<string, string>;
  /** myColoring goId -> selected color + palette button name */
  coloringSelected: Record<string, { color: RGBA; name: string }>;
  /** myColoring_image goId -> isCorrect */
  coloringCorrect: Record<string, boolean>;
  pageStates: Record<string, PageScoreState>;
  currentQuestionIndex: number;
  furthestVisited: number;
  correctCount: number;
  wrongAnswerCount: number;
  attemptCount: number;
  answersRevealed: boolean;
  answersChecked: boolean;
  muted: boolean;
  playingAudioName: string | null;
  logs: LogEntry[];
}

const COLOR_GREEN: RGBA = [0, 1, 0, 1];
const COLOR_ORANGE: RGBA = [1, 159 / 255, 0, 1];
const COLOR_PEACH: RGBA = [1, 203 / 255, 119 / 255, 1];
const COLOR_BLACK: RGBA = [0, 0, 0, 1];
const COLOR_HEART: RGBA = [1, 110 / 255, 73 / 255, 1];
const COLOR_WHITE: RGBA = [1, 1, 1, 1];

export class KidzWonderRuntime {
  scene: SceneGraph;
  state: RuntimeState;
  private listeners = new Set<() => void>();
  private audioElements: HTMLAudioElement[] = [];
  private logSeq = 1;
  private timers: number[] = [];

  constructor(scene: SceneGraph, aspectMode: AspectMode = '16:9') {
    this.scene = scene;
    this.state = this.buildInitialState(aspectMode);
    this.startActivity();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    this.state = {
      ...this.state,
      activeMap: { ...this.state.activeMap },
      imageColorOverrides: { ...this.state.imageColorOverrides },
      textColorOverrides: { ...this.state.textColorOverrides },
      textOverrides: { ...this.state.textOverrides },
      toggleValues: { ...this.state.toggleValues },
      dropdownValues: { ...this.state.dropdownValues },
      inputValues: { ...this.state.inputValues },
      dragParents: { ...this.state.dragParents },
      connections: { ...this.state.connections },
      connectionColors: { ...this.state.connectionColors },
      coloringSelected: { ...this.state.coloringSelected },
      pageStates: { ...this.state.pageStates },
    };
    for (const fn of this.listeners) fn();
  }

  destroy() {
    this.stopAllAudio();
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    this.listeners.clear();
  }

  private addLog(message: string, kind: LogEntry['kind'] = 'info') {
    const now = new Date();
    const time = now.toTimeString().slice(0, 8);
    this.state.logs = [
      { id: this.logSeq++, time, message, kind },
      ...this.state.logs.slice(0, 79),
    ];
  }

  private resolveCanvasAndQC(aspectMode: AspectMode): { canvasGoId: string | null; qcPid: string | null } {
    const cc = this.scene.canvasChecker;
    if (cc && cc.canvasList.length > 0) {
      const idx = aspectMode === '4:3' && cc.canvasList.length > 1 ? 1 : 0;
      const canvasGoId = cc.canvasList[idx] ?? cc.canvasList[0];
      const qcPid = (idx === 1 ? cc.qCont2Pid : cc.qCont1Pid) ?? cc.qCont1Pid ?? cc.qCont2Pid;
      return { canvasGoId, qcPid };
    }
    const preferredName = aspectMode === '4:3' ? '4:3' : '16:9';
    const matchCanvas =
      this.scene.canvases.find((c) => c.renderMode !== 2 && c.name.includes(preferredName)) ||
      this.scene.canvases.find((c) => c.renderMode !== 2) ||
      this.scene.canvases[0];
    const canvasGoId = matchCanvas?.goId ?? null;
    let qcPid: string | null = null;
    for (const [pid, qc] of Object.entries(this.scene.qControllers)) {
      if (qc.canvas === canvasGoId || (canvasGoId && this.isDescendantOf(qc.goId, canvasGoId))) {
        qcPid = pid;
        break;
      }
    }
    if (!qcPid) {
      qcPid = Object.keys(this.scene.qControllers)[0] ?? null;
    }
    return { canvasGoId, qcPid };
  }

  private isDescendantOf(nodeId: string, ancestorId: string): boolean {
    let cur: string | null = nodeId;
    let guard = 0;
    while (cur && guard++ < 64) {
      if (cur === ancestorId) return true;
      cur = this.scene.nodes[cur]?.parentId ?? null;
    }
    return false;
  }

  private findAncestorPage(nodeId: string): SceneNode | null {
    let cur: string | null = this.scene.nodes[nodeId]?.parentId ?? null;
    let guard = 0;
    while (cur && guard++ < 64) {
      const n = this.scene.nodes[cur];
      if (!n) break;
      if (n.components.myPage) return n;
      cur = n.parentId;
    }
    return null;
  }

  private findAncestorWithComp(nodeId: string, compName: keyof SceneNode['components']): SceneNode | null {
    let cur: string | null = this.scene.nodes[nodeId]?.parentId ?? null;
    let guard = 0;
    while (cur && guard++ < 64) {
      const n = this.scene.nodes[cur];
      if (!n) break;
      if (n.components[compName]) return n;
      cur = n.parentId;
    }
    return null;
  }

  private buildInitialState(aspectMode: AspectMode): RuntimeState {
    const { canvasGoId, qcPid } = this.resolveCanvasAndQC(aspectMode);
    const activeMap: Record<string, boolean> = {};
    const toggleValues: Record<string, boolean> = {};
    const dropdownValues: Record<string, number> = {};
    const inputValues: Record<string, string> = {};
    const sliderValues: Record<string, number> = {};
    const dragParents: Record<string, string> = {};
    const dragHomeParents: Record<string, string> = {};
    const pageStates: Record<string, PageScoreState> = {};

    for (const [id, node] of Object.entries(this.scene.nodes)) {
      activeMap[id] = node.active;
      if (node.components.Toggle) {
        toggleValues[id] = false; // KidzWonder resets toggles on fresh load
      }
      if (node.components.Dropdown) {
        dropdownValues[id] = node.components.Dropdown.value;
      }
      if (node.components.InputField) {
        inputValues[id] = '';
      }
      if (node.components.Slider) {
        sliderValues[id] = node.components.Slider.value;
      }
      if (node.components.myDragDrop_item && node.parentId) {
        dragParents[id] = node.parentId;
        dragHomeParents[id] = node.parentId;
      }
    }

    // Activate selected canvas, deactivate others
    for (const c of this.scene.canvases) {
      activeMap[c.goId] = c.goId === canvasGoId;
    }
    if (this.scene.canvasChecker) {
      activeMap[this.scene.canvasChecker.goId] = false;
    }

    // Initialize myPage states & register modules for active canvas
    const qc = qcPid ? this.scene.qControllers[qcPid] : null;
    if (qc) {
      for (const qGoId of qc.questions) {
        const qNode = this.scene.nodes[qGoId];
        if (!qNode) continue;
        pageStates[qGoId] = {
          pageGoId: qGoId,
          pageName: qNode.name,
          disableScore: Boolean(qNode.components.myPage?.disableScore),
          modules: {},
          pageScore: 0,
          hasUserActivity: false,
        };
      }
    }

    // Register all scoring modules under their owning page
    for (const [id, node] of Object.entries(this.scene.nodes)) {
      if (canvasGoId && !this.isDescendantOf(id, canvasGoId)) continue;
      const page = this.findAncestorPage(id);
      if (!page || !pageStates[page.id]) continue;
      const ps = pageStates[page.id];

      if (node.components.myChoiceSingle_correct) {
        ps.modules[`choiceSingle_${id}`] = 0;
      }
      if (node.components.myChoiceMultiple) {
        ps.modules[`choiceMultiple_${id}`] = 0;
      }
      if (node.components.myDragDrop_item && !node.components.myDragDrop_item.isEmpty) {
        ps.modules[`dragdrop_${id}`] = 0;
      }
      if (node.components.myConnection_child && !node.components.myConnection_child.isEmpty) {
        ps.modules[`link_${id}`] = 0;
      }
      if (node.components.myColoring_image && !node.components.myColoring_image.isEmpty) {
        ps.modules[`coloring_${id}`] = 0;
      }
      if (node.components.myDropdown) {
        ps.modules[`dropdown_${id}`] = 0;
      }
      if (node.components.myInput) {
        ps.modules[`input_${id}`] = 0;
      }
    }

    return {
      aspectMode,
      activeCanvasGoId: canvasGoId,
      activeQControllerPid: qcPid,
      activeMap,
      imageColorOverrides: {},
      textColorOverrides: {},
      textOverrides: {},
      toggleValues,
      dropdownValues,
      inputValues,
      sliderValues,
      dragParents,
      dragHomeParents,
      connections: {},
      connectionColors: {},
      coloringSelected: {},
      coloringCorrect: {},
      pageStates,
      currentQuestionIndex: 0,
      furthestVisited: 0,
      correctCount: 0,
      wrongAnswerCount: 0,
      attemptCount: 0,
      answersRevealed: false,
      answersChecked: false,
      muted: false,
      playingAudioName: null,
      logs: [],
    };
  }

  getActiveQC(): QControllerData | null {
    const pid = this.state.activeQControllerPid;
    return pid ? this.scene.qControllers[pid] ?? null : null;
  }

  setAspectMode(mode: AspectMode) {
    if (mode === this.state.aspectMode) return;
    this.stopAllAudio();
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    this.state = this.buildInitialState(mode);
    this.startActivity();
    this.addLog(`Aspect ratio switched to ${mode}`, 'nav');
    this.emit();
  }

  restartActivity() {
    this.stopAllAudio();
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    const muted = this.state.muted;
    this.state = this.buildInitialState(this.state.aspectMode);
    this.state.muted = muted;
    this.startActivity();
    this.addLog('Activity restarted', 'nav');
    this.emit();
  }

  setMuted(muted: boolean) {
    this.state.muted = muted;
    if (muted) this.stopAllAudio();
    this.emit();
  }

  stopAllAudio() {
    for (const el of this.audioElements) {
      el.pause();
      el.currentTime = 0;
    }
    this.audioElements = [];
    this.state.playingAudioName = null;
  }

  playAudioSourceByPid(pid: string | null) {
    if (!pid) return;
    const goId = this.scene.compToGo[pid] ?? pid;
    const node = this.scene.nodes[goId];
    const as = node?.components.AudioSource;
    if (!as || !as.clipId) return;
    this.playAudioClip(as.clipId, as.volume, as.loop);
  }

  playAudioClip(clipId: string, volume = 1, loop = false) {
    const clip = this.scene.audioClips[clipId];
    if (!clip || !clip.url) return;
    if (this.state.muted) {
      this.addLog(`Audio muted: ${clip.name}`, 'audio');
      this.emit();
      return;
    }
    this.stopAllAudio();
    const audio = new Audio(clip.url);
    audio.volume = Math.max(0, Math.min(1, volume));
    audio.loop = loop;
    this.state.playingAudioName = clip.name;
    this.addLog(`Playing audio: ${clip.name}`, 'audio');
    audio.onended = () => {
      this.audioElements = this.audioElements.filter((a) => a !== audio);
      if (this.audioElements.length === 0) {
        this.state.playingAudioName = null;
        this.emit();
      }
    };
    this.audioElements.push(audio);
    audio.play().catch(() => {
      this.state.playingAudioName = null;
      this.emit();
    });
    this.emit();
  }

  // ---- qController lifecycle ----

  private isFreeNavOn(qc: QControllerData): boolean {
    return qc.freeNavigation && !qc.minusLifeOnWrong;
  }

  private pageAllowsProgress(qc: QControllerData, idx: number): boolean {
    const qGoId = qc.questions[idx];
    if (!qGoId) return false;
    const ps = this.state.pageStates[qGoId];
    return Boolean(ps && (ps.disableScore || ps.hasUserActivity));
  }

  private freeNavGate(qc: QControllerData): number {
    if (!this.isFreeNavOn(qc) || qc.questions.length === 0) return 0;
    const max = Math.max(0, Math.min(this.state.furthestVisited, qc.questions.length - 1));
    const gate = max + (this.pageAllowsProgress(qc, max) ? 1 : 0);
    return Math.max(0, Math.min(gate, qc.questions.length));
  }

  private applyFreeNavButtons(qc: QControllerData) {
    if (qc.backBtn) {
      this.state.activeMap[qc.backBtn] = this.isFreeNavOn(qc) && this.state.currentQuestionIndex > 0;
    }
    if (this.isFreeNavOn(qc) && qc.nextBtn) {
      const gate = this.freeNavGate(qc);
      this.state.activeMap[qc.nextBtn] = this.state.currentQuestionIndex < gate;
    }
  }

  private setNavDotColor(qc: QControllerData, childIndex: number, color: RGBA) {
    if (!qc.navDots) return;
    const navNode = this.scene.nodes[qc.navDots];
    const dotGoId = navNode?.children[childIndex];
    if (dotGoId) {
      this.state.imageColorOverrides[dotGoId] = color;
    }
  }

  private playQuestionAudio(qc: QControllerData, idx: number) {
    if (!qc.soundEnabled) return;
    const qGoId = qc.questions[idx];
    const qNode = qGoId ? this.scene.nodes[qGoId] : null;
    const audioChildId = qNode?.children[2];
    if (audioChildId) {
      this.playAudioSourceByPid(audioChildId);
    }
  }

  startActivity() {
    const qc = this.getActiveQC();
    if (!qc) return;
    this.state.currentQuestionIndex = 0;
    this.state.furthestVisited = 0;
    this.state.correctCount = 0;
    this.state.wrongAnswerCount = 0;

    for (let i = 0; i < qc.questions.length; i++) {
      this.state.activeMap[qc.questions[i]] = i === 0;
    }
    if (qc.finishScreen) this.state.activeMap[qc.finishScreen] = false;
    if (qc.tryAgainScreen) this.state.activeMap[qc.tryAgainScreen] = false;
    if (qc.tryLaterScreen) this.state.activeMap[qc.tryLaterScreen] = false;
    if (qc.correctImage) this.state.activeMap[qc.correctImage] = false;
    if (qc.wrongImage) this.state.activeMap[qc.wrongImage] = false;
    if (qc.blocker) this.state.activeMap[qc.blocker] = false;

    this.setNavDotColor(qc, 1, COLOR_GREEN);
    this.applyFreeNavButtons(qc);
    this.addLog(`Started activity (${qc.questions.length} pages)`, 'nav');
  }

  jumpToPage(idx: number) {
    const qc = this.getActiveQC();
    if (!qc || idx < 0 || idx >= qc.questions.length) return;
    this.stopAllAudio();
    if (qc.finishScreen) this.state.activeMap[qc.finishScreen] = false;
    if (qc.tryAgainScreen) this.state.activeMap[qc.tryAgainScreen] = false;
    if (qc.tryLaterScreen) this.state.activeMap[qc.tryLaterScreen] = false;

    for (let i = 0; i < qc.questions.length; i++) {
      this.state.activeMap[qc.questions[i]] = i === idx;
      this.setNavDotColor(qc, i + 1, i === idx ? COLOR_GREEN : COLOR_ORANGE);
    }
    this.state.currentQuestionIndex = idx;
    this.state.furthestVisited = Math.max(this.state.furthestVisited, idx);
    this.state.answersRevealed = false;
    this.state.answersChecked = false;
    this.applyFreeNavButtons(qc);
    this.addLog(`Jumped to page ${idx + 1}/${qc.questions.length}`, 'nav');
    this.emit();
  }

  instantNextQ() {
    const qc = this.getActiveQC();
    if (!qc) return;
    this.stopAllAudio();

    if (qc.minusLifeOnWrong) {
      const curQ = qc.questions[this.state.currentQuestionIndex];
      const ps = this.state.pageStates[curQ];
      if (ps?.disableScore) {
        this.state.correctCount++;
      } else if (ps && Math.abs(ps.pageScore - 1) < 0.001) {
        this.playAudioSourceByPid(qc.correctAudioPid);
        this.state.correctCount++;
        if (qc.correctImage) this.state.activeMap[qc.correctImage] = true;
      } else {
        this.playAudioSourceByPid(qc.wrongAudioPid);
        if (qc.wrongImage) this.state.activeMap[qc.wrongImage] = true;
      }
      if (qc.blocker) this.state.activeMap[qc.blocker] = true;
      this.emit();

      const timer = window.setTimeout(() => {
        if (qc.blocker) this.state.activeMap[qc.blocker] = false;
        if (ps && !ps.disableScore && Math.abs(ps.pageScore - 1) >= 0.001) {
          this.state.wrongAnswerCount++;
          const hearts = qc.heartsContainer ? this.scene.nodes[qc.heartsContainer]?.children ?? [] : [];
          const hId = hearts[this.state.wrongAnswerCount - 1];
          if (hId) this.state.imageColorOverrides[hId] = COLOR_BLACK;
          if (hearts.length > 0 && this.state.wrongAnswerCount >= hearts.length) {
            this.state.attemptCount++;
            this.showEndScreen(this.state.attemptCount < qc.attemptLimit ? 'tryAgain' : 'tryLater');
            return;
          }
        }
        this.advanceQuestionIndex(qc, COLOR_PEACH);
      }, 1500);
      this.timers.push(timer);
      return;
    }

    if (this.isFreeNavOn(qc)) {
      const gate = this.freeNavGate(qc);
      if (this.state.currentQuestionIndex >= qc.questions.length - 1) {
        if (this.state.currentQuestionIndex >= gate) {
          this.applyFreeNavButtons(qc);
          this.emit();
          return;
        }
        this.finishSlide();
        return;
      }
      if (this.state.currentQuestionIndex >= gate) {
        this.applyFreeNavButtons(qc);
        this.emit();
        return;
      }
    }

    this.advanceQuestionIndex(qc, COLOR_ORANGE);
  }

  private advanceQuestionIndex(qc: QControllerData, prevDotColor: RGBA) {
    if (this.state.currentQuestionIndex >= qc.questions.length - 1) {
      this.finishSlide();
      return;
    }
    const prev = this.state.currentQuestionIndex;
    const next = prev + 1;
    this.state.currentQuestionIndex = next;
    if (qc.correctImage) this.state.activeMap[qc.correctImage] = false;
    if (qc.wrongImage) this.state.activeMap[qc.wrongImage] = false;
    this.state.activeMap[qc.questions[next]] = true;
    this.state.activeMap[qc.questions[prev]] = false;
    this.setNavDotColor(qc, next + 1, COLOR_GREEN);
    this.setNavDotColor(qc, prev + 1, prevDotColor);
    this.playQuestionAudio(qc, next);

    if (this.isFreeNavOn(qc)) {
      this.state.furthestVisited = Math.max(this.state.furthestVisited, next);
    }
    this.state.answersRevealed = false;
    this.state.answersChecked = false;
    this.applyFreeNavButtons(qc);
    this.addLog(`Page ${next + 1}/${qc.questions.length}`, 'nav');
    this.emit();
  }

  instantPrevQ() {
    const qc = this.getActiveQC();
    if (!qc) return;
    this.stopAllAudio();
    if (this.state.currentQuestionIndex <= 0) {
      this.applyFreeNavButtons(qc);
      this.emit();
      return;
    }
    const prev = this.state.currentQuestionIndex;
    const next = prev - 1;
    this.state.currentQuestionIndex = next;
    this.state.activeMap[qc.questions[next]] = true;
    this.state.activeMap[qc.questions[prev]] = false;
    this.setNavDotColor(qc, next + 1, COLOR_GREEN);
    this.setNavDotColor(qc, prev + 1, COLOR_ORANGE);
    this.playQuestionAudio(qc, next);
    this.state.answersRevealed = false;
    this.state.answersChecked = false;
    this.applyFreeNavButtons(qc);
    this.addLog(`Page ${next + 1}/${qc.questions.length}`, 'nav');
    this.emit();
  }

  instantCall(pageNumber: number) {
    const qc = this.getActiveQC();
    if (!qc || this.isFreeNavOn(qc)) return;
    this.jumpToPage(pageNumber - 1);
  }

  nextQ() {
    const qc = this.getActiveQC();
    if (!qc) return;
    if (this.state.currentQuestionIndex >= qc.questions.length - 1) {
      this.finishSlide();
      return;
    }
    if (qc.blocker) this.state.activeMap[qc.blocker] = true;
    this.emit();
    const timer = window.setTimeout(() => {
      if (qc.blocker) this.state.activeMap[qc.blocker] = false;
      this.advanceQuestionIndex(qc, COLOR_ORANGE);
    }, 1400);
    this.timers.push(timer);
  }

  finishSlide() {
    const qc = this.getActiveQC();
    if (!qc) return;
    this.stopAllAudio();
    let totalModules = 0;
    let totalCorrects = 0;
    for (const ps of Object.values(this.state.pageStates)) {
      if (ps.disableScore) continue;
      const vals = Object.values(ps.modules);
      totalModules += vals.length;
      totalCorrects += vals.reduce((a, b) => a + b, 0);
    }

    for (const q of qc.questions) {
      this.state.activeMap[q] = false;
    }
    if (qc.finishScreen) this.state.activeMap[qc.finishScreen] = true;
    if (qc.scoreText) {
      const scoreStr =
        qc.isAssessment || qc.isAssignment || this.isFreeNavOn(qc)
          ? `${Math.round(totalCorrects)}/${totalModules}`
          : `${this.state.correctCount}/${qc.questions.length}`;
      this.state.textOverrides[qc.scoreText] = scoreStr;
    }
    this.playAudioSourceByPid(qc.completedAudioPid);
    this.addLog(`Activity finished! Score: ${Math.round(totalCorrects)}/${totalModules}`, 'score');
    this.emit();
  }

  private showEndScreen(kind: 'tryAgain' | 'tryLater') {
    const qc = this.getActiveQC();
    if (!qc) return;
    for (const q of qc.questions) this.state.activeMap[q] = false;
    if (kind === 'tryAgain' && qc.tryAgainScreen) this.state.activeMap[qc.tryAgainScreen] = true;
    if (kind === 'tryLater' && qc.tryLaterScreen) this.state.activeMap[qc.tryLaterScreen] = true;
    this.addLog(`Ended: ${kind}`, 'nav');
    this.emit();
  }

  // ---- Scoring helpers ----

  private updateModuleScore(nodeId: string, moduleKey: string, score: number, markActivity = true) {
    const page = this.findAncestorPage(nodeId);
    if (!page) return;
    const ps = this.state.pageStates[page.id];
    if (!ps) return;
    const prev = ps.modules[moduleKey];
    if (prev !== score || markActivity) {
      ps.hasUserActivity = true;
    }
    ps.modules[moduleKey] = score;
    const vals = Object.values(ps.modules);
    ps.pageScore = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;

    const qc = this.getActiveQC();
    if (qc) {
      this.applyFreeNavButtons(qc);
    }
  }

  private markPageActivity(nodeId: string) {
    const page = this.findAncestorPage(nodeId);
    if (!page) return;
    const ps = this.state.pageStates[page.id];
    if (!ps) return;
    ps.hasUserActivity = true;
    const qc = this.getActiveQC();
    if (qc) {
      this.applyFreeNavButtons(qc);
    }
  }

  private enableNextIfConfigured() {
    const qc = this.getActiveQC();
    if (qc && qc.nextOnChange && qc.nextBtn) {
      this.state.activeMap[qc.nextBtn] = true;
    }
  }

  // ---- Interactive Component Handlers ----

  handleButtonClick(nodeId: string) {
    const node = this.scene.nodes[nodeId];
    if (!node) return;

    // 1. myColoring_color
    if (node.components.myColoring_color) {
      this.handleColoringColorClick(nodeId);
    }

    // 2. audioBtn
    if (node.components.audioBtn && node.components.AudioSource) {
      this.playAudioSourceByPid(nodeId);
    }

    // 3. questionAudioControl
    if (node.components.questionAudioControl?.sesPid) {
      this.playAudioSourceByPid(node.components.questionAudioControl.sesPid);
    }

    // 4. Persistent Button.onClick listeners
    const btn = node.components.Button;
    if (btn && btn.onClick.length > 0) {
      for (const call of btn.onClick) {
        this.invokePersistentCall(call);
      }
    }

    this.emit();
  }

  private invokePersistentCall(call: PersistentCall) {
    const targetGoId = call.targetPid ? this.scene.compToGo[call.targetPid] ?? call.targetPid : null;
    const m = call.methodName;
    const t = call.targetType;

    if (m === 'Play' && (t.includes('AudioSource') || (targetGoId && this.scene.nodes[targetGoId]?.components.AudioSource))) {
      this.playAudioSourceByPid(call.targetPid);
      return;
    }
    if (m === 'SetActive' && targetGoId) {
      this.state.activeMap[targetGoId] = call.boolArg;
      return;
    }
    if (m === 'startQ') {
      this.startActivity();
      return;
    }
    if (m === 'instantNextQ') {
      this.instantNextQ();
      return;
    }
    if (m === 'instantPrevQ') {
      this.instantPrevQ();
      return;
    }
    if (m === 'nextQ') {
      this.nextQ();
      return;
    }
    if (m === 'instantCall') {
      this.instantCall(call.intArg);
      return;
    }
    if (m === 'restartGame') {
      this.restartActivity();
      return;
    }
    if (m === 'BackToIsland' || m === 'BackToMenu') {
      this.addLog(`${m}() called (returns to island in Unity app — restarting in web player)`, 'nav');
      this.restartActivity();
      return;
    }
    if (m === 'playSound') {
      if (targetGoId) {
        const tn = this.scene.nodes[targetGoId];
        if (tn?.components.questionAudioControl?.sesPid) {
          this.playAudioSourceByPid(tn.components.questionAudioControl.sesPid);
        } else {
          this.playAudioSourceByPid(targetGoId);
        }
      }
      return;
    }
    if (m === 'clearPage') {
      this.clearCurrentPage();
      return;
    }
    if (m === 'checkAnswer') {
      this.toggleCheckAnswers();
      return;
    }
    if (m === 'Batest' || m === 'showAnswers') {
      this.toggleShowAnswers();
      return;
    }
    if (m === 'closeSelf') {
      this.startActivity();
      return;
    }
  }

  handleToggleClick(nodeId: string) {
    const node = this.scene.nodes[nodeId];
    const toggle = node?.components.Toggle;
    if (!node || !toggle || !toggle.interactable) return;

    const currentVal = Boolean(this.state.toggleValues[nodeId]);
    let nextVal = !currentVal;

    // Handle ToggleGroup mutual exclusion
    if (toggle.groupPid) {
      const groupGoId = this.scene.compToGo[toggle.groupPid] ?? toggle.groupPid;
      const group = this.scene.nodes[groupGoId]?.components.ToggleGroup;
      if (currentVal && group && !group.allowSwitchOff) {
        return; // cannot uncheck the only active toggle in group
      }
      if (nextVal) {
        // Turn off sibling toggles in same group
        for (const [otherId, otherNode] of Object.entries(this.scene.nodes)) {
          if (otherId !== nodeId && otherNode.components.Toggle?.groupPid === toggle.groupPid) {
            if (this.state.toggleValues[otherId]) {
              this.state.toggleValues[otherId] = false;
              this.onToggleValueChanged(otherId, false);
            }
          }
        }
      }
    }

    this.state.toggleValues[nodeId] = nextVal;
    this.onToggleValueChanged(nodeId, nextVal);
    this.emit();
  }

  private onToggleValueChanged(nodeId: string, isOn: boolean) {
    const node = this.scene.nodes[nodeId];
    if (!node) return;
    const qc = this.getActiveQC();

    if (node.components.myChoiceSingle_correct) {
      this.enableNextIfConfigured();
      this.updateModuleScore(nodeId, `choiceSingle_${nodeId}`, isOn ? 1 : 0, true);
      if (isOn && node.components.myChoiceSingle_correct.slideQ_sb && qc) {
        this.playAudioSourceByPid(qc.correctAudioPid);
        this.nextQ();
      } else if (isOn && node.components.myChoiceSingle_correct.slideQ_pb && qc) {
        this.nextQ();
      }
    }

    if (node.components.myChoiceSingle_wrong) {
      this.enableNextIfConfigured();
      this.markPageActivity(nodeId);
      if (isOn && node.components.myChoiceSingle_wrong.slideQ_sb && qc) {
        this.playAudioSourceByPid(qc.wrongAudioPid);
      }
      if (isOn && node.components.myChoiceSingle_wrong.slideQ_pb && qc) {
        this.nextQ();
      }
    }

    if (node.components.myChoiceMultiple_correct || node.components.myChoiceMultiple_wrong) {
      this.enableNextIfConfigured();
      const parent = node.parentId ? this.scene.nodes[node.parentId] : null;
      if (parent?.components.myChoiceMultiple) {
        this.recalculateMultipleChoice(parent.id);
      }
    }
  }

  private recalculateMultipleChoice(multiGoId: string) {
    const parent = this.scene.nodes[multiGoId];
    if (!parent) return;
    let total = 0;
    let sum = 0;
    for (const cid of parent.children) {
      const c = this.scene.nodes[cid];
      if (!c) continue;
      const isOn = Boolean(this.state.toggleValues[cid]);
      if (c.components.myChoiceMultiple_correct) {
        total++;
        sum += isOn ? 1 : 0;
      } else if (c.components.myChoiceMultiple_wrong) {
        total++;
        sum += isOn ? 0 : 1;
      }
    }
    const finalScore = total > 0 && sum / total >= 1 ? 1 : 0;
    this.updateModuleScore(multiGoId, `choiceMultiple_${multiGoId}`, finalScore, true);
  }

  // ---- Drag & Drop ----

  handleDragDrop(itemGoId: string, targetSlotGoId: string | null) {
    const node = this.scene.nodes[itemGoId];
    const dd = node?.components.myDragDrop_item;
    if (!node || !dd) return;

    const qc = this.getActiveQC();
    if (qc && qc.nextBtn) this.state.activeMap[qc.nextBtn] = true;

    if (targetSlotGoId && this.scene.nodes[targetSlotGoId]?.isSlot) {
      this.state.dragParents[itemGoId] = targetSlotGoId;
      const isCorrect = dd.slotGoId === targetSlotGoId;
      if (!dd.isEmpty) {
        this.updateModuleScore(itemGoId, `dragdrop_${itemGoId}`, isCorrect ? 1 : 0, true);
      } else {
        this.markPageActivity(itemGoId);
      }
      this.addLog(
        `Dropped "${node.name}" -> "${this.scene.nodes[targetSlotGoId].name}" (${isCorrect ? 'correct' : 'wrong'})`,
        'score'
      );
    } else {
      const home = this.state.dragHomeParents[itemGoId];
      if (home) this.state.dragParents[itemGoId] = home;
      if (!dd.isEmpty) {
        this.updateModuleScore(itemGoId, `dragdrop_${itemGoId}`, 0, true);
      }
    }
    this.emit();
  }

  // ---- Connections (Line matching) ----

  handleConnect(parentGoId: string, childGoId: string) {
    const child = this.scene.nodes[childGoId];
    const cc = child?.components.myConnection_child;
    if (!child || !cc) return;

    const qc = this.getActiveQC();
    if (qc && qc.nextBtn) this.state.activeMap[qc.nextBtn] = true;

    // Single connection check (if parentCount === childCount under same parent container)
    const container = child.parentId ? this.scene.nodes[child.parentId] : null;
    if (container) {
      let pCount = 0;
      let cCount = 0;
      for (const sid of container.children) {
        if (this.scene.nodes[sid]?.components.myConnection_parent) pCount++;
        if (this.scene.nodes[sid]?.components.myConnection_child) cCount++;
      }
      if (pCount === cCount) {
        for (const [otherChild, otherParent] of Object.entries(this.state.connections)) {
          if (otherChild !== childGoId && otherParent === parentGoId) {
            delete this.state.connections[otherChild];
            this.updateConnectionScore(otherChild);
          }
        }
      }
    }

    this.state.connections[childGoId] = parentGoId;
    delete this.state.connectionColors[childGoId];
    this.updateConnectionScore(childGoId);
    this.addLog(
      `Connected "${this.scene.nodes[parentGoId]?.name}" <-> "${child.name}" (${
        cc.correctParentGoId === parentGoId ? 'correct' : 'wrong'
      })`,
      'score'
    );
    this.emit();
  }

  handleDisconnect(nodeGoId: string) {
    const node = this.scene.nodes[nodeGoId];
    if (!node) return;
    if (node.components.myConnection_child) {
      delete this.state.connections[nodeGoId];
      delete this.state.connectionColors[nodeGoId];
      this.updateConnectionScore(nodeGoId);
    } else if (node.components.myConnection_parent) {
      for (const [cid, pid] of Object.entries(this.state.connections)) {
        if (pid === nodeGoId) {
          delete this.state.connections[cid];
          delete this.state.connectionColors[cid];
          this.updateConnectionScore(cid);
        }
      }
    }
    this.emit();
  }

  private updateConnectionScore(childGoId: string) {
    const cc = this.scene.nodes[childGoId]?.components.myConnection_child;
    if (!cc) return;
    const connectedParent = this.state.connections[childGoId];
    const ok = Boolean(connectedParent && connectedParent === cc.correctParentGoId);
    if (!cc.isEmpty) {
      this.updateModuleScore(childGoId, `link_${childGoId}`, ok ? 1 : 0, true);
    } else {
      this.markPageActivity(childGoId);
    }
  }

  // ---- Coloring ----

  private handleColoringColorClick(colorBtnGoId: string) {
    const btnNode = this.scene.nodes[colorBtnGoId];
    const img = btnNode?.components.Image;
    const coloringNode = this.findAncestorWithComp(colorBtnGoId, 'myColoring');
    if (!btnNode || !img || !coloringNode) return;

    const color: RGBA = [...img.color] as RGBA;
    this.state.coloringSelected[coloringNode.id] = { color, name: btnNode.name };
    this.addLog(`Selected color "${btnNode.name}"`, 'info');

    if (coloringNode.components.myColoring?.singleObject) {
      const containerId = coloringNode.children[0];
      const targetImgId = containerId ? this.scene.nodes[containerId]?.children[0] : null;
      if (targetImgId) {
        this.handleColoringImageClick(targetImgId);
      }
    }
  }

  handleColoringImageClick(imageGoId: string) {
    const imgNode = this.scene.nodes[imageGoId];
    const ci = imgNode?.components.myColoring_image;
    const coloringNode = this.findAncestorWithComp(imageGoId, 'myColoring');
    if (!imgNode || !ci || !coloringNode) return;

    const sel = this.state.coloringSelected[coloringNode.id];
    if (!sel) {
      this.addLog('Pick a color from the palette first!', 'warn');
      this.emit();
      return;
    }

    const qc = this.getActiveQC();
    if (qc && qc.nextBtn) this.state.activeMap[qc.nextBtn] = true;

    this.state.imageColorOverrides[imageGoId] = sel.color;
    const isCorrect = ci.correctText === sel.name;
    this.state.coloringCorrect[imageGoId] = isCorrect;
    if (!ci.isEmpty) {
      this.updateModuleScore(imageGoId, `coloring_${imageGoId}`, isCorrect ? 1 : 0, true);
    } else {
      this.markPageActivity(imageGoId);
    }
    this.addLog(`Colored "${imgNode.name}" with "${sel.name}" (${isCorrect ? 'correct' : 'wrong'})`, 'score');
    this.emit();
  }

  // ---- Dropdown & Input ----

  handleDropdownChange(nodeId: string, value: number) {
    const node = this.scene.nodes[nodeId];
    const dd = node?.components.Dropdown;
    const mdd = node?.components.myDropdown;
    if (!node || !dd) return;
    this.state.dropdownValues[nodeId] = value;
    const qc = this.getActiveQC();
    if (qc && qc.nextBtn) this.state.activeMap[qc.nextBtn] = true;
    if (mdd) {
      const selected = dd.options[value] ?? '';
      const correct = dd.options[mdd.correctIdx] ?? mdd.correctText;
      this.updateModuleScore(nodeId, `dropdown_${nodeId}`, selected === correct ? 1 : 0, true);
    }
    this.emit();
  }

  handleInputChange(nodeId: string, value: string) {
    const node = this.scene.nodes[nodeId];
    const mi = node?.components.myInput;
    if (!node) return;
    this.state.inputValues[nodeId] = value;
    this.enableNextIfConfigured();
    if (mi) {
      const cleaned = value.trim().replace(/ +/g, ' ');
      const ok = mi.caseSensitive
        ? mi.correctTexts.includes(cleaned)
        : mi.correctTexts.some((t) => t.toLowerCase() === cleaned.toLowerCase());
      this.updateModuleScore(nodeId, `input_${nodeId}`, ok ? 1 : 0, true);
    }
    this.emit();
  }

  // ---- Helper Actions: Check / Reveal / Clear ----

  toggleShowAnswers() {
    const qc = this.getActiveQC();
    if (!qc) return;
    const pageId = qc.questions[this.state.currentQuestionIndex];
    if (!pageId) return;
    this.state.answersRevealed = !this.state.answersRevealed;

    for (const [id, node] of Object.entries(this.scene.nodes)) {
      if (!this.isDescendantOf(id, pageId)) continue;
      if (node.components.myChoiceSingle_correct) {
        this.state.toggleValues[id] = this.state.answersRevealed;
      } else if (node.components.myChoiceSingle_wrong) {
        if (this.state.answersRevealed) this.state.toggleValues[id] = false;
      } else if (node.components.myChoiceMultiple_correct) {
        this.state.toggleValues[id] = this.state.answersRevealed;
      } else if (node.components.myChoiceMultiple_wrong) {
        if (this.state.answersRevealed) this.state.toggleValues[id] = false;
      } else if (node.components.myDragDrop_item?.slotGoId) {
        this.state.dragParents[id] = this.state.answersRevealed
          ? node.components.myDragDrop_item.slotGoId
          : this.state.dragHomeParents[id];
      } else if (node.components.myConnection_child?.correctParentGoId) {
        if (this.state.answersRevealed) {
          this.state.connections[id] = node.components.myConnection_child.correctParentGoId;
          this.state.connectionColors[id] = '#22c55e';
        } else {
          delete this.state.connections[id];
          delete this.state.connectionColors[id];
        }
      } else if (node.components.myInput && node.components.myInput.correctTexts.length > 0) {
        this.state.inputValues[id] = this.state.answersRevealed ? node.components.myInput.correctTexts[0] : '';
      }
    }
    this.addLog(this.state.answersRevealed ? 'Revealed page answers' : 'Hid page answers', 'info');
    this.emit();
  }

  toggleCheckAnswers() {
    const qc = this.getActiveQC();
    if (!qc) return;
    const pageId = qc.questions[this.state.currentQuestionIndex];
    if (!pageId) return;
    this.state.answersChecked = !this.state.answersChecked;

    for (const [id, node] of Object.entries(this.scene.nodes)) {
      if (!this.isDescendantOf(id, pageId)) continue;
      if (node.components.myConnection_child) {
        const connected = this.state.connections[id];
        if (!this.state.answersChecked) {
          delete this.state.connectionColors[id];
        } else if (connected) {
          this.state.connectionColors[id] =
            connected === node.components.myConnection_child.correctParentGoId ? '#22c55e' : '#ef4444';
        }
      }
    }
    this.addLog(this.state.answersChecked ? 'Checked answers' : 'Cleared check highlights', 'score');
    this.emit();
  }

  clearCurrentPage() {
    const qc = this.getActiveQC();
    if (!qc) return;
    const pageId = qc.questions[this.state.currentQuestionIndex];
    if (!pageId) return;
    for (const [id, node] of Object.entries(this.scene.nodes)) {
      if (!this.isDescendantOf(id, pageId)) continue;
      if (node.components.Toggle) this.state.toggleValues[id] = false;
      if (node.components.myDragDrop_item) this.state.dragParents[id] = this.state.dragHomeParents[id];
      if (node.components.myConnection_child) {
        delete this.state.connections[id];
        delete this.state.connectionColors[id];
      }
      if (node.components.myColoring_image) {
        this.state.imageColorOverrides[id] = COLOR_WHITE;
      }
      if (node.components.myInput) this.state.inputValues[id] = '';
      if (node.components.myDropdown) this.state.dropdownValues[id] = 0;
    }
    const ps = this.state.pageStates[pageId];
    if (ps) {
      for (const k of Object.keys(ps.modules)) ps.modules[k] = 0;
      ps.pageScore = 0;
      ps.hasUserActivity = false;
    }
    this.addLog('Cleared current page answers', 'info');
    this.emit();
  }

  getScoreSummary(): { totalCorrect: number; totalModules: number; pagesCompleted: number; totalPages: number } {
    let totalCorrect = 0;
    let totalModules = 0;
    let pagesCompleted = 0;
    const allPages = Object.values(this.state.pageStates);
    for (const ps of allPages) {
      if (ps.disableScore) continue;
      const vals = Object.values(ps.modules);
      totalModules += vals.length;
      totalCorrect += vals.reduce((a, b) => a + b, 0);
      if (ps.hasUserActivity) pagesCompleted++;
    }
    return {
      totalCorrect: Math.round(totalCorrect),
      totalModules,
      pagesCompleted,
      totalPages: allPages.length,
    };
  }
}
