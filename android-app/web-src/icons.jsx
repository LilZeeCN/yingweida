const SvgIcon = ({ children, size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {children}
  </svg>
);

const IconLibrary = (props) => (
  <SvgIcon {...props}>
    <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
    <path d="M8 7h6" />
    <path d="M8 11h8" />
  </SvgIcon>
);

const IconHeadphones = (props) => (
  <SvgIcon {...props}>
    <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
    <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
  </SvgIcon>
);

const IconBrain = (props) => (
  <SvgIcon {...props}>
    <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
    <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
    <path d="M12 5v13" />
  </SvgIcon>
);

const IconBookmark = (props) => (
  <SvgIcon {...props}>
    <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
  </SvgIcon>
);

const IconPlay = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M6.5 4.8c0-.8.88-1.28 1.56-.86l11.2 6.8a1 1 0 0 1 0 1.72l-11.2 6.8A1 1 0 0 1 6.5 18.4V4.8z" />
  </svg>
);

const IconPause = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
    <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
  </svg>
);

const IconRotateBack = (props) => (
  <SvgIcon {...props}>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </SvgIcon>
);

const IconRepeat = (props) => (
  <SvgIcon {...props}>
    <path d="m17 2 4 4-4 4" />
    <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
    <path d="m7 22-4-4 4-4" />
    <path d="M21 13v1a4 4 0 0 1-4 4H3" />
  </SvgIcon>
);

const IconLock = (props) => (
  <SvgIcon {...props}>
    <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </SvgIcon>
);

const IconUnlock = (props) => (
  <SvgIcon {...props}>
    <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 9.9-1" />
  </SvgIcon>
);

const IconCheck = (props) => (
  <SvgIcon {...props}>
    <path d="M20 6 9 17l-5-5" />
  </SvgIcon>
);

const IconAlert = (props) => (
  <SvgIcon {...props}>
    <circle cx="12" cy="12" r="10" />
    <line x1="12" x2="12" y1="8" y2="12" />
    <line x1="12" x2="12.01" y1="16" y2="16" />
  </SvgIcon>
);

const IconVolume = (props) => (
  <SvgIcon {...props}>
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </SvgIcon>
);

const IconSparkles = (props) => (
  <SvgIcon {...props}>
    <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
  </SvgIcon>
);

const IconSend = (props) => (
  <SvgIcon {...props}>
    <path d="m22 2-7 20-4-9-9-4Z" />
    <path d="M22 2 11 13" />
  </SvgIcon>
);

const IconShield = (props) => (
  <SvgIcon {...props}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
    <path d="m9 12 2 2 4-4" />
  </SvgIcon>
);

const IconSliders = (props) => (
  <SvgIcon {...props}>
    <line x1="4" x2="4" y1="21" y2="14" />
    <line x1="4" x2="4" y1="10" y2="3" />
    <line x1="12" x2="12" y1="21" y2="12" />
    <line x1="12" x2="12" y1="8" y2="3" />
    <line x1="20" x2="20" y1="21" y2="16" />
    <line x1="20" x2="20" y1="12" y2="3" />
    <line x1="2" x2="6" y1="14" y2="14" />
    <line x1="10" x2="14" y1="8" y2="8" />
    <line x1="18" x2="22" y1="16" y2="16" />
  </SvgIcon>
);

const IconSmartphone = (props) => (
  <SvgIcon {...props}>
    <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
    <path d="M12 18h.01" />
  </SvgIcon>
);

const IconTablet = (props) => (
  <SvgIcon {...props}>
    <rect width="18" height="14" x="3" y="5" rx="2" ry="2" />
    <path d="M17 12h.01" />
  </SvgIcon>
);

const IconMoon = (props) => (
  <SvgIcon {...props}>
    <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
  </SvgIcon>
);

const IconSun = (props) => (
  <SvgIcon {...props}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2" /><path d="M12 20v2" />
    <path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" />
    <path d="M2 12h2" /><path d="M20 12h2" />
    <path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />
  </SvgIcon>
);

const IconClose = (props) => (
  <SvgIcon {...props}>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </SvgIcon>
);

const IconChevronRight = (props) => (
  <SvgIcon {...props}>
    <path d="m9 18 6-6-6-6" />
  </SvgIcon>
);

const IconChevronDown = (props) => (
  <SvgIcon {...props}>
    <path d="m6 9 6 6 6-6" />
  </SvgIcon>
);

const IconBookOpen = (props) => (
  <SvgIcon {...props}>
    <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
    <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
  </SvgIcon>
);

const IconEye = (props) => (
  <SvgIcon {...props}>
    <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </SvgIcon>
);

const IconPenTool = (props) => (
  <SvgIcon {...props}>
    <path d="m12 19 7-7 3 3-7 7-3-3z" />
    <path d="m18 13-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
    <path d="m2 2 7.586 7.586" />
    <circle cx="11" cy="11" r="2" />
  </SvgIcon>
);

const IconEraser = (props) => (
  <SvgIcon {...props}>
    <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" />
    <path d="M22 21H7" />
    <path d="m5 11 9 9" />
  </SvgIcon>
);

const IconTranslate = (props) => (
  <SvgIcon {...props}>
    <path d="m5 8 6 6" />
    <path d="m4 14 6-6 2-3" />
    <path d="M2 5h12" />
    <path d="M7 2h1" />
    <path d="m22 22-5-10-5 10" />
    <path d="M14 18h6" />
  </SvgIcon>
);

const IconDownloadCloud = (props) => (
  <SvgIcon {...props}>
    <path d="M12 13v8l-4-4" />
    <path d="m12 21 4-4" />
    <path d="M4.393 15.269A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.436 8.284" />
  </SvgIcon>
);

const IconMistakes = (props) => (
  <SvgIcon {...props}>
    <rect x="4" y="3" width="16" height="18" rx="2.5" />
    <path d="m9.5 8.5 5 5" />
    <path d="m14.5 8.5-5 5" />
    <path d="M8.5 17h7" />
  </SvgIcon>
);

const IconTrainingPlan = (props) => (
  <SvgIcon {...props}>
    <rect x="4" y="5" width="16" height="16" rx="2.5" />
    <path d="M8 3v4m8-4v4M4 10h16m-12 5 2.5 2.5L16 13" />
  </SvgIcon>
);

const IconVocabulary = (props) => (
  <SvgIcon {...props}>
    <rect x="3.5" y="5" width="13" height="15" rx="2.5" />
    <path d="M9 5V4a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-1.5M7 15l3-6 3 6m-5-2h4" />
  </SvgIcon>
);

const IconVocabularyShuffle = (props) => (
  <SvgIcon {...props}>
    <path d="M3 6h3c4 0 8 12 12 12h3m-4-4 4 4-4 4M3 18h3c1.5 0 3-1.9 4.5-4.3m3-3.4C15 7.9 16.5 6 18 6h3m-4-4 4 4-4 4" />
  </SvgIcon>
);

const IconBookshelf = (props) => (
  <SvgIcon {...props}>
    <rect x="3" y="4.5" width="4" height="14.5" rx="1" />
    <rect x="8.5" y="6.5" width="4" height="12.5" rx="1" />
    <path d="M14.2 5.4 17.8 4.4 21 17.8 17.4 18.8 Z" />
    <path d="M2 19.5h20" />
  </SvgIcon>
);

const IconSettings = (props) => (
  <SvgIcon {...props}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </SvgIcon>
);

const IconWand = (props) => (
  <SvgIcon {...props}>
    <path d="m15 4-1 2-2 1 2 1 1 2 1-2 2-1-2-1-1-2Z" />
    <path d="m6 15-3 3 3 3 3-3" />
    <path d="m3 21 11-11" />
    <path d="m14 10 3 3" />
  </SvgIcon>
);

const IconLayers = (props) => (
  <SvgIcon {...props}>
    <polygon points="12 3 2 8.5 12 14 22 8.5 12 3" />
    <polyline points="2 13 12 18.5 22 13" />
    <polyline points="2 17.5 12 23 22 17.5" />
  </SvgIcon>
);

const IconChevronLeft = (props) => (
  <SvgIcon {...props}>
    <path d="m15 18-6-6 6-6" />
  </SvgIcon>
);

const IconArrowRight = (props) => (
  <SvgIcon {...props}>
    <path d="M5 12h14" />
    <path d="m13 5 7 7-7 7" />
  </SvgIcon>
);

const IconMoreHorizontal = ({ size = 18, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <circle cx="5.5" cy="12" r="1.65" />
    <circle cx="12" cy="12" r="1.65" />
    <circle cx="18.5" cy="12" r="1.65" />
  </svg>
);

const IconListToc = (props) => (
  <SvgIcon {...props}>
    <line x1="9" y1="6" x2="20" y2="6" />
    <line x1="9" y1="12" x2="20" y2="12" />
    <line x1="9" y1="18" x2="20" y2="18" />
    <circle cx="4.5" cy="6" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="4.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="4.5" cy="18" r="1.2" fill="currentColor" stroke="none" />
  </SvgIcon>
);

const IconPlus = (props) => (
  <SvgIcon {...props}>
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  </SvgIcon>
);

const IconSearch = (props) => (
  <SvgIcon {...props}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </SvgIcon>
);

const IconFileText = (props) => (
  <SvgIcon {...props}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="16" y1="13" x2="8" y2="13" />
    <line x1="16" y1="17" x2="8" y2="17" />
  </SvgIcon>
);

const IconUpload = (props) => (
  <SvgIcon {...props}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </SvgIcon>
);

const IconTrash = (props) => (
  <SvgIcon {...props}>
    <path d="M3 6h18" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  </SvgIcon>
);

const IconBookMarked = (props) => (
  <SvgIcon {...props}>
    <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
    <polyline points="10 2 10 10 13 7 16 10 16 2" />
  </SvgIcon>
);

Object.assign(window, {
  IconLibrary, IconHeadphones, IconBrain, IconBookmark,
  IconPlay, IconPause, IconRotateBack, IconRepeat,
  IconLock, IconUnlock, IconCheck, IconAlert,
  IconVolume, IconSparkles, IconSend, IconShield,
  IconSliders, IconSmartphone, IconTablet, IconMoon,
  IconSun, IconClose, IconChevronRight, IconChevronDown,
  IconBookOpen, IconEye, IconPenTool, IconEraser, IconTranslate,
  IconDownloadCloud, IconMistakes, IconTrainingPlan, IconVocabulary, IconVocabularyShuffle,
  IconBookshelf, IconSettings, IconWand, IconLayers,
  IconChevronLeft, IconArrowRight, IconMoreHorizontal, IconListToc,
  IconPlus, IconSearch, IconFileText, IconUpload, IconTrash, IconBookMarked
});
