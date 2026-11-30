export type RGBA = [number, number, number, number];

export interface BundleListItem {
  id: string;
  name: string;
  category: string;
  platform: string;
  sizeBytes: number;
  source: 'local' | 'uploaded';
}

export interface PersistentCall {
  targetPid: string | null;
  targetType: string;
  methodName: string;
  mode: number;
  boolArg: boolean;
  intArg: number;
  floatArg: number;
  stringArg: string;
  objectArgPid: string | null;
}

export interface RectTransformData {
  is3DTransform?: boolean;
  anchorMin: [number, number];
  anchorMax: [number, number];
  anchoredPosition: [number, number];
  sizeDelta: [number, number];
  pivot: [number, number];
  localScale: [number, number, number];
  localRotation: [number, number, number, number];
  localPosition: [number, number, number];
}

export interface SpriteAsset {
  id: string;
  name?: string;
  url?: string;
  width?: number;
  height?: number;
  border?: [number, number, number, number]; // left, bottom, right, top
  ppu?: number;
  error?: string;
}

export interface AudioClipAsset {
  id: string;
  name: string;
  url?: string;
  error?: string;
}

export interface FontAssetMeta {
  id: string;
  assetName: string;
  familyName: string;
  styleName: string;
  url?: string | null;
}

export interface QControllerData {
  pid: string;
  goId: string;
  questions: string[];
  blocker: string | null;
  correctAudioPid: string | null;
  wrongAudioPid: string | null;
  completedAudioPid: string | null;
  finishScreen: string | null;
  tryAgainScreen: string | null;
  tryLaterScreen: string | null;
  soundEnabled: boolean;
  doublePic: boolean;
  navDots: string | null;
  minusLifeOnWrong: boolean;
  heartsContainer: string | null;
  correctImage: string | null;
  wrongImage: string | null;
  attemptLimit: number;
  scoreText: string | null;
  nextOnChange: boolean;
  nextBtn: string | null;
  backBtn: string | null;
  freeNavigation: boolean;
  isAssessment: boolean;
  isAssignment: boolean;
  canvas: string | null;
}

export interface CanvasCheckerData {
  pid: string;
  goId: string;
  canvasList: string[];
  startBtnPid: string | null;
  qCont1Pid: string | null;
  qCont2Pid: string | null;
}

export interface NodeComponents {
  Canvas?: { pid: string; enabled: boolean; renderMode: number; sortingOrder: number };
  CanvasScaler?: {
    pid: string;
    uiScaleMode: number;
    referenceResolution: [number, number];
    matchWidthOrHeight: number;
    referencePixelsPerUnit?: number;
  };
  CanvasGroup?: {
    pid: string;
    enabled: boolean;
    alpha: number;
    interactable: boolean;
    blocksRaycasts: boolean;
    ignoreParentGroups: boolean;
  };
  AudioSource?: {
    pid: string;
    enabled: boolean;
    clipId: string | null;
    playOnAwake: boolean;
    volume: number;
    loop: boolean;
    mute: boolean;
  };
  Image?: {
    pid: string;
    enabled: boolean;
    spriteId: string | null;
    color: RGBA;
    imageType: number; // 0 Simple, 1 Sliced, 2 Tiled, 3 Filled
    preserveAspect: boolean;
    fillCenter: boolean;
    fillMethod: number;
    fillAmount: number;
    raycastTarget: boolean;
    ppuMultiplier: number;
  };
  RawImage?: {
    pid: string;
    enabled: boolean;
    color: RGBA;
    raycastTarget: boolean;
  };
  TMP_Text?: {
    pid: string;
    enabled: boolean;
    text: string;
    color: RGBA;
    fontAssetId?: string | null;
    fontSize: number;
    fontSizeMin: number;
    fontSizeMax: number;
    enableAutoSizing: boolean;
    fontStyle: number;
    fontWeight: number;
    horizontalAlignment: number;
    verticalAlignment: number;
    isRichText: boolean;
    wrapping: number;
    raycastTarget: boolean;
    margin: [number, number, number, number];
  };
  Text?: {
    pid: string;
    enabled: boolean;
    text: string;
    color: RGBA;
    fontSize: number;
    fontStyle: number;
    alignment: number;
    bestFit: boolean;
    raycastTarget: boolean;
  };
  Button?: {
    pid: string;
    enabled: boolean;
    interactable: boolean;
    targetGraphicPid: string | null;
    onClick: PersistentCall[];
  };
  Toggle?: {
    pid: string;
    enabled: boolean;
    interactable: boolean;
    isOn: boolean;
    graphicPid: string | null;
    groupPid: string | null;
    onValueChanged: PersistentCall[];
  };
  ToggleGroup?: {
    pid: string;
    enabled: boolean;
    allowSwitchOff: boolean;
  };
  Slider?: {
    pid: string;
    enabled: boolean;
    interactable: boolean;
    minValue: number;
    maxValue: number;
    value: number;
    wholeNumbers: boolean;
    direction: number;
    fillRectPid: string | null;
    handleRectPid: string | null;
  };
  Dropdown?: {
    pid: string;
    enabled: boolean;
    interactable: boolean;
    value: number;
    options: string[];
  };
  InputField?: {
    pid: string;
    enabled: boolean;
    interactable: boolean;
    text: string;
    characterLimit: number;
    placeholderPid: string | null;
  };
  HorizontalLayoutGroup?: {
    pid: string;
    enabled: boolean;
    padding: [number, number, number, number]; // left, right, top, bottom
    childAlignment: number;
    spacing: number;
    childForceExpandWidth: boolean;
    childForceExpandHeight: boolean;
    childControlWidth: boolean;
    childControlHeight: boolean;
    reverseArrangement: boolean;
  };
  VerticalLayoutGroup?: {
    pid: string;
    enabled: boolean;
    padding: [number, number, number, number];
    childAlignment: number;
    spacing: number;
    childForceExpandWidth: boolean;
    childForceExpandHeight: boolean;
    childControlWidth: boolean;
    childControlHeight: boolean;
    reverseArrangement: boolean;
  };
  GridLayoutGroup?: {
    pid: string;
    enabled: boolean;
    padding: [number, number, number, number];
    childAlignment: number;
    cellSize: [number, number];
    spacing: [number, number];
    startCorner: number;
    startAxis: number;
    constraint: number;
    constraintCount: number;
  };
  Outline?: {
    pid: string;
    enabled: boolean;
    color: RGBA;
    distance: [number, number];
  };
  Mask?: { pid: string; enabled: boolean; showMaskGraphic: boolean };
  RectMask2D?: { pid: string; enabled: boolean; showMaskGraphic: boolean };
  CanvasChecker?: CanvasCheckerData;
  qController?: QControllerData;
  myPages?: { pid: string };
  myPage?: { pid: string; disableScore: boolean };
  myChoiceSingle_correct?: { pid: string; slideQ_sb: boolean; slideQ_pb: boolean };
  myChoiceSingle_wrong?: { pid: string; slideQ_sb: boolean; slideQ_pb: boolean };
  myChoiceMultiple?: { pid: string };
  myChoiceMultiple_correct?: { pid: string };
  myChoiceMultiple_wrong?: { pid: string };
  myDragDrop_item?: { pid: string; slotGoId: string | null; isEmpty: boolean };
  myConnection_parent?: { pid: string; linePrefabPid: string | null };
  myConnection_child?: { pid: string; correctParentGoId: string | null; isEmpty: boolean };
  myColoring?: { pid: string; singleObject: boolean };
  myColoring_color?: { pid: string };
  myColoring_image?: { pid: string; isEmpty: boolean; correctIdx: number; correctText: string };
  myDropdown?: { pid: string; correctIdx: number; correctText: string };
  myInput?: { pid: string; correctTexts: string[]; caseSensitive: boolean };
  audioBtn?: { pid: string };
  questionAudioControl?: { pid: string; sesPid: string | null };
  introControl?: { pid: string; intros: string[]; activitySoundPid: string | null };
  answerController?: { pid: string };
  SlotCount?: { pid: string };
  ItemCount?: { pid: string };
  MouseHover?: { pid: string };
  nextBlocker?: { pid: string };
  ExamManager?: { pid: string };
}

export interface SceneNode {
  id: string;
  name: string;
  active: boolean;
  tag: number;
  layer: number;
  parentId: string | null;
  children: string[];
  transformId: string | null;
  rectTransform: RectTransformData | null;
  components: NodeComponents;
  componentPids: string[];
  isSlot?: boolean;
}

export interface SceneGraph {
  bundleId: string;
  bundleFileName: string;
  assetName: string;
  rootGoId: string | null;
  canvases: { goId: string; name: string; renderMode: number }[];
  canvasChecker: CanvasCheckerData | null;
  qControllers: Record<string, QControllerData>;
  compToGo: Record<string, string>;
  componentTypes: Record<string, string>;
  sprites: Record<string, SpriteAsset>;
  audioClips: Record<string, AudioClipAsset>;
  fonts?: Record<string, { id: string; name: string; url: string }>;
  fontAssets?: Record<string, FontAssetMeta>;
  nodes: Record<string, SceneNode>;
}

export type AspectMode = '16:9' | '4:3';
