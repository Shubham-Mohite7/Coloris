import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  Copy,
  Download,
  Focus,
  Github,
  ImageDown,
  ImagePlus,
  Linkedin,
  Loader2,
  Menu,
  MousePointer2,
  Save,
  Trash2,
  X,
  Globe,
} from 'lucide-react';
import { clamp, contrastLevel, contrastRatio } from './utils/color';
import { extractPaletteFromFile, isSupportedLocalImageFile } from './utils/localImage';
import { extractPalette, toDisplayColor } from './utils/palette';

const TARGET_PALETTE_SIZE = 8;
const ANALYSIS_INTERVAL = 1000;
const DEDUPE_DISTANCE = 42;

const DEDUPE_SENSITIVITY = {
  low: 60,
  medium: DEDUPE_DISTANCE,
  high: 25,
};

const RESOLUTION_PRESETS = {
  '480p': { width: 640, height: 480 },
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
  '4K': { width: 3840, height: 2160 },
};

const defaultPalette = [
  { hex: '#f8f5ef', rgb: '248, 245, 239', count: 120, source: 'ambient' },
  { hex: '#92b7ff', rgb: '146, 183, 255', count: 92, source: 'ambient' },
  { hex: '#55d6a7', rgb: '85, 214, 167', count: 84, source: 'ambient' },
  { hex: '#f4b66b', rgb: '244, 182, 107', count: 76, source: 'ambient' },
  { hex: '#d77cf2', rgb: '215, 124, 242', count: 64, source: 'ambient' },
  { hex: '#14141c', rgb: '20, 20, 28', count: 58, source: 'ambient' },
];

function getLuminance({ r, g, b }) {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function ContrastBadges({ color, id }) {
  const comparisons = [
    { label: 'Black', hex: '#000', textColor: { r: 0, g: 0, b: 0 } },
    { label: 'White', hex: '#fff', textColor: { r: 255, g: 255, b: 255 } },
  ];

  return (
    <span
      id={id}
      className="mt-2 grid gap-0.5 rounded-md border border-black/10 bg-white p-1.5 text-[10px] leading-snug text-black"
      title="WCAG 2.2 normal-text contrast; ratings use the unrounded ratio"
    >
      <span className="font-bold">WCAG text contrast</span>
      {comparisons.map(({ label, hex, textColor }) => {
        const ratio = contrastRatio(color, textColor);
        return (
          <span key={label} className="flex flex-wrap items-baseline justify-between gap-x-1">
            <span className="font-medium"><span className="sr-only">{label} </span>{hex}</span>
            <span className="whitespace-nowrap font-bold">{ratio.toFixed(2)}:1 {contrastLevel(ratio)}</span>
          </span>
        );
      })}
    </span>
  );
}

function getVideoSamplePoint(event, video) {
  const rect = video.getBoundingClientRect();
  const clientX = event.clientX ?? event.touches?.[0]?.clientX;
  const clientY = event.clientY ?? event.touches?.[0]?.clientY;

  if (clientX == null || clientY == null) return null;

  const elementRatio = rect.width / rect.height;
  const videoRatio = video.videoWidth / video.videoHeight;
  let renderedWidth = rect.width;
  let renderedHeight = rect.height;
  let offsetX = 0;
  let offsetY = 0;

  if (videoRatio > elementRatio) {
    renderedHeight = rect.height;
    renderedWidth = rect.height * videoRatio;
    offsetX = (rect.width - renderedWidth) / 2;
  } else {
    renderedWidth = rect.width;
    renderedHeight = rect.width / videoRatio;
    offsetY = (rect.height - renderedHeight) / 2;
  }

  const x = clamp((clientX - rect.left - offsetX) / renderedWidth, 0, 1);
  const y = clamp((clientY - rect.top - offsetY) / renderedHeight, 0, 1);

  return {
    x: Math.round(x * video.videoWidth),
    y: Math.round(y * video.videoHeight),
    screenX: clientX - rect.left,
    screenY: clientY - rect.top,
  };
}

function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const uploadedImageUrlRef = useRef(null);
  const streamRef = useRef(null);
  const intervalRef = useRef(null);
  const cameraRequestRef = useRef(0);
  const [cameraState, setCameraState] = useState('idle');
  const [uploadedImageUrl, setUploadedImageUrl] = useState(null);
  const [isImageLoading, setIsImageLoading] = useState(false);
  const [palette, setPalette] = useState(defaultPalette);
  const [copiedHex, setCopiedHex] = useState('');
  const [message, setMessage] = useState('Ready to discover color');
  const [sampleMarker, setSampleMarker] = useState(null);
  const [capturedAt, setCapturedAt] = useState(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [savedPalettes, setSavedPalettes] = useState([]);
  const [showSavePopup, setShowSavePopup] = useState(false);
  const [showExportPopup, setShowExportPopup] = useState(false);
  const [exportMessage, setExportMessage] = useState('');
  const [selectedPalette, setSelectedPalette] = useState(null);
  const [exportSource, setExportSource] = useState('current');
  const [showTutorial, setShowTutorial] = useState(true);
  const [resolution, setResolution] = useState('720p');
  const [isCameraControlsOpen, setIsCameraControlsOpen] = useState(false);
  const [actualResolution, setActualResolution] = useState(null);
  const [isPaletteSettingsOpen, setIsPaletteSettingsOpen] = useState(false);
  const [isExportOptionsOpen, setIsExportOptionsOpen] = useState(false);
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showLicenseModal, setShowLicenseModal] = useState(false);
  const [paletteSize, setPaletteSize] = useState(TARGET_PALETTE_SIZE);
  const [colorFormat, setColorFormat] = useState('hex-rgb');
  const [autoSave, setAutoSave] = useState(false);
  const [dedupeSensitivity, setDedupeSensitivity] = useState('medium');

  const isCameraActive = cameraState === 'active';
  const isStarting = cameraState === 'starting';
  const showUploadedImage = Boolean(uploadedImageUrl) && !isCameraActive;

  useEffect(() => {
    if (showTutorial) {
      const timer = window.setTimeout(() => {
        setShowTutorial(false);
      }, 10000);
      return () => window.clearTimeout(timer);
    }
  }, [showTutorial]);

  const status = useMemo(() => {
    if (cameraState === 'active') return { label: 'Live analysis', tone: 'bg-emerald-300', pulse: true };
    if (cameraState === 'starting') return { label: 'Requesting camera', tone: 'bg-sky-300', pulse: true };
    if (cameraState === 'error') return { label: 'Camera unavailable', tone: 'bg-rose-300', pulse: false };
    return { label: 'Camera paused', tone: 'bg-white/50', pulse: false };
  }, [cameraState]);

  const stopCamera = useCallback(() => {
    cameraRequestRef.current += 1;
    window.clearInterval(intervalRef.current);
    intervalRef.current = null;

    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraState('idle');
    setMessage('Ready to discover color');
  }, []);

  const replaceUploadedImageUrl = useCallback((url) => {
    if (uploadedImageUrlRef.current) URL.revokeObjectURL(uploadedImageUrlRef.current);
    uploadedImageUrlRef.current = url;
    setUploadedImageUrl(url);
  }, []);

  const handleImageSelect = async (event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file || isImageLoading) return;

    stopCamera();
    setSampleMarker(null);
    setIsImageLoading(true);
    setMessage('Reading image...');

    try {
      replaceUploadedImageUrl(isSupportedLocalImageFile(file) ? URL.createObjectURL(file) : null);
      const next = await extractPaletteFromFile(file, {
        canvas: canvasRef.current,
        targetSize: paletteSize,
        dedupeDistance: DEDUPE_SENSITIVITY[dedupeSensitivity],
      });
      if (fileInputRef.current !== input) return;

      setPalette(next.slice(0, paletteSize));
      setMessage(next.length
        ? `Palette extracted from ${file.name} (${next.length} colors)`
        : 'No distinct colors found in this image.');
    } catch (error) {
      if (fileInputRef.current !== input) return;

      setMessage(error.message);
      replaceUploadedImageUrl(null);
    } finally {
      if (fileInputRef.current === input) setIsImageLoading(false);
    }
  };

  const analyzeFrame = useCallback(() => {
    if (!videoRef.current || !canvasRef.current || videoRef.current.readyState < 2) return;
    const nextPalette = extractPalette(videoRef.current, canvasRef.current, paletteSize, DEDUPE_SENSITIVITY[dedupeSensitivity]);
    if (nextPalette.length) {
      setPalette(nextPalette.slice(0, paletteSize));
      setMessage(`Palette refreshed from ${nextPalette.length} live colors`);
      
      if (autoSave) {
        const newPalette = {
          id: Date.now(),
          name: `Auto-saved ${new Date().toLocaleTimeString()}`,
          colors: nextPalette.slice(0, paletteSize),
          createdAt: new Date().toISOString(),
        };
        const updatedPalettes = [newPalette, ...savedPalettes].slice(0, 50);
        setSavedPalettes(updatedPalettes);
        localStorage.setItem('coloris-saved-palettes', JSON.stringify(updatedPalettes));
      }
    }
  }, [paletteSize, dedupeSensitivity, autoSave, savedPalettes]);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState('error');
      setMessage('This browser does not expose camera access.');
      return;
    }

    const requestId = ++cameraRequestRef.current;
    setCameraState('starting');
    setMessage('Waiting for camera permission...');

    try {
      const preset = RESOLUTION_PRESETS[resolution];
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: preset.width },
          height: { ideal: preset.height },
        },
        audio: false,
      });

      if (requestId !== cameraRequestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();
      if (requestId !== cameraRequestRef.current) return;

      const actualWidth = video.videoWidth;
      const actualHeight = video.videoHeight;
      setActualResolution(`${actualWidth}x${actualHeight}`);

      replaceUploadedImageUrl(null);
      setCameraState('active');
      setMessage(`Camera active at ${actualWidth}x${actualHeight}`);
      analyzeFrame();
      window.clearInterval(intervalRef.current);
      intervalRef.current = window.setInterval(analyzeFrame, ANALYSIS_INTERVAL);
    } catch (error) {
      if (requestId !== cameraRequestRef.current) return;

      setCameraState('error');
      setMessage(error?.name === 'NotAllowedError' ? 'Camera permission was denied.' : 'Could not start the camera.');
    }
  }, [analyzeFrame, replaceUploadedImageUrl, resolution]);

  const toggleCamera = () => {
    if (isCameraActive || isStarting) {
      stopCamera();
    } else {
      startCamera();
    }
  };

  const copyColor = async (color) => {
    try {
      const displayColor = toDisplayColor(color, colorFormat);
      await navigator.clipboard.writeText(displayColor.displayValue);
      setCopiedHex(color.hex);
      setMessage(`${displayColor.displayValue.toUpperCase()} copied`);
      window.setTimeout(() => setCopiedHex(''), 1300);
    } catch {
      setMessage('Copy failed. Select the value manually.');
    }
  };

  const captureFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) {
      setMessage('Start the camera before capturing a frame.');
      return;
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      link.href = url;
      link.download = `coloris-frame-${timestamp}.png`;
      link.click();
      URL.revokeObjectURL(url);
      setCapturedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      setMessage('Frame captured as a PNG');
    }, 'image/png');
  };

  const sampleFromVideo = (event) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth || cameraState !== 'active') return;

    const point = getVideoSamplePoint(event, video);
    if (!point) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const [r, g, b] = context.getImageData(point.x, point.y, 1, 1).data;
    const sampled = toDisplayColor({ r, g, b, count: 999, source: 'picked' }, colorFormat);

    setPalette((current) => [sampled, ...current.filter((color) => color.hex !== sampled.hex)].slice(0, paletteSize));
    setSampleMarker({ x: point.screenX, y: point.screenY, hex: sampled.hex, id: Date.now() });
    setMessage(`${sampled.displayValue.toUpperCase()} sampled from the frame`);
    window.setTimeout(() => setSampleMarker(null), 1200);
  };

  const savePalette = () => {
    const newPalette = {
      id: Date.now(),
      name: `Palette ${savedPalettes.length + 1}`,
      colors: palette,
      createdAt: new Date().toISOString(),
    };
    const updatedPalettes = [newPalette, ...savedPalettes];
    setSavedPalettes(updatedPalettes);
    localStorage.setItem('coloris-saved-palettes', JSON.stringify(updatedPalettes));
    setMessage('Palette saved!');
    setShowSavePopup(true);
    window.setTimeout(() => setShowSavePopup(false), 2500);
  };

  const deletePalette = (id) => {
    const updatedPalettes = savedPalettes.filter((p) => p.id !== id);
    setSavedPalettes(updatedPalettes);
    localStorage.setItem('coloris-saved-palettes', JSON.stringify(updatedPalettes));
    setMessage('Palette deleted');
  };

  useEffect(() => {
    if (!streamRef.current) {
      setMessage('Ready to discover color');
    }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem('coloris-saved-palettes');
    if (saved) {
      try {
        setSavedPalettes(JSON.parse(saved));
      } catch (e) {
        console.error('Failed to load saved palettes', e);
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      cameraRequestRef.current += 1;
      window.clearInterval(intervalRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (uploadedImageUrlRef.current) {
        URL.revokeObjectURL(uploadedImageUrlRef.current);
        uploadedImageUrlRef.current = null;
      }
    };
  }, []);

  return (
    <main className="relative min-h-dvh overflow-hidden bg-black text-white">
      <video
        ref={videoRef}
        className={`absolute inset-0 h-full w-full object-cover transition duration-700 ${
          isCameraActive ? 'scale-100 opacity-100' : 'opacity-0'
        }`}
        hidden={showUploadedImage && !isStarting}
        playsInline
        muted
        onClick={sampleFromVideo}
        aria-label="Live camera feed"
      />

      {showUploadedImage && (
        <img
          src={uploadedImageUrl}
          alt="Uploaded image for palette extraction"
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      {!isCameraActive && !showUploadedImage && (
        <div className="absolute inset-0 bg-black" />
      )}

      <canvas ref={canvasRef} className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleImageSelect}
        hidden
      />

      {sampleMarker && (
        <div
          key={sampleMarker.id}
          className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 animate-rise"
          style={{ left: sampleMarker.x, top: sampleMarker.y }}
        >
          <div className="grid h-16 w-16 sm:h-20 sm:w-20 place-items-center rounded-full border border-white/45 bg-black/25 shadow-glow backdrop-blur-xl">
            <div className="h-7 w-7 sm:h-9 sm:w-9 rounded-full border border-white/70" style={{ backgroundColor: sampleMarker.hex }} />
          </div>
        </div>
      )}

      <section className="pointer-events-none relative z-10 min-h-dvh px-3 py-3 sm:px-6 sm:py-6 lg:px-8">
        <header className="pointer-events-auto mb-4 sm:mb-6 flex justify-center items-center">
          <img 
            src="/logo.png" 
            alt="C" 
            className="h-10 w-10 sm:h-12 sm:w-12 md:h-14 md:w-14 lg:h-16 lg:w-16 object-contain -mr-3"
          />
          <h1 className="text-xl font-extrabold tracking-tight bg-gradient-to-r from-white via-white/90 to-white/70 bg-clip-text text-transparent sm:text-2xl md:text-3xl lg:text-4xl">olōris</h1>
        </header>

        <button
          className="pointer-events-auto fixed left-3 top-3 z-30 glass-button inline-flex h-11 w-11 items-center justify-center rounded-full text-white transition hover:bg-white/18 active:scale-[0.98] sm:left-6 sm:top-6 sm:h-12 sm:w-12"
          type="button"
          aria-label="Menu"
          onClick={() => setIsSidebarOpen(!isSidebarOpen)}
        >
          <Menu size={20} className="sm:w-[22px]" />
        </button>

        {isSidebarOpen && (
          <>
            <div
              className="pointer-events-auto fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity"
              onClick={() => setIsSidebarOpen(false)}
            />
            <aside className="pointer-events-auto fixed left-0 top-0 z-50 h-full w-[75vw] max-w-sm transform border-r border-white/10 bg-black/80 backdrop-blur-3xl shadow-2xl transition-transform duration-300 ease-out sm:w-80">
              <div className="flex h-full flex-col">
                <div className="flex items-center justify-between border-b border-white/10 p-3 sm:p-6">
                  <h2 className="text-lg font-bold text-white sm:text-xl">Menu</h2>
                  <button
                    className="glass-button inline-flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/18 hover:text-white"
                    type="button"
                    onClick={() => setIsSidebarOpen(false)}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
                </div>

                <nav className="flex-1 overflow-y-auto p-3 sm:p-6">
                  <div className="space-y-1">
                    <button
                      className="w-full rounded-xl px-3 py-2.5 text-left text-white/70 transition hover:bg-white/10 hover:text-white sm:px-4 sm:py-3"
                      onClick={() => setIsCameraControlsOpen(!isCameraControlsOpen)}
                    >
                      <div className="flex items-center justify-between gap-2 sm:gap-3">
                        <div className="flex items-center gap-2 sm:gap-3">
                          <Camera size={16} className="sm:h-[18px] sm:w-[18px]" />
                          <span className="font-medium text-sm sm:text-base">Camera Controls</span>
                        </div>
                        <ChevronDown size={14} className={`sm:h-[16px] sm:w-[16px] transition-transform ${isCameraControlsOpen ? 'rotate-180' : ''}`} />
                      </div>
                    </button>
                    {isCameraControlsOpen && (
                      <div className="px-3 py-2 sm:px-4">
                        <label className="mb-2 block text-[10px] font-semibold uppercase tracking-wider text-white/40 sm:text-xs">Resolution</label>
                        <div className="relative">
                          <select
                            value={resolution}
                            onChange={(e) => {
                              setResolution(e.target.value);
                              if (isCameraActive) {
                                stopCamera();
                                const requestId = cameraRequestRef.current;
                                setTimeout(() => {
                                  if (requestId === cameraRequestRef.current) startCamera();
                                }, 100);
                              }
                            }}
                            className="glass-button w-full appearance-none rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-xs text-white outline-none backdrop-blur-xl transition hover:bg-white/10 focus:border-white/30 focus:bg-white/15 sm:px-4 sm:py-3 sm:text-sm"
                          >
                            <option value="480p">480p (640x480)</option>
                            <option value="720p">720p (1280x720)</option>
                            <option value="1080p">1080p (1920x1080)</option>
                            <option value="4K">4K (3840x2160)</option>
                          </select>
                          <ChevronDown size={14} className="sm:h-[16px] sm:w-[16px] pointer-events-none absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 text-white/50" />
                        </div>
                        {actualResolution && (
                          <p className="mt-2 text-[10px] text-white/50 sm:text-xs">
                            Actual: <span className="font-medium text-white/70">{actualResolution}</span>
                          </p>
                        )}
                      </div>
                    )}
                    <button
                      className="w-full rounded-xl px-3 py-2.5 text-left text-white/70 transition hover:bg-white/10 hover:text-white sm:px-4 sm:py-3"
                      onClick={() => setIsPaletteSettingsOpen(!isPaletteSettingsOpen)}
                    >
                      <div className="flex items-center justify-between gap-2 sm:gap-3">
                        <div className="flex items-center gap-2 sm:gap-3">
                          <Focus size={16} className="sm:h-[18px] sm:w-[18px]" />
                          <span className="font-medium text-sm sm:text-base">Palette Settings</span>
                        </div>
                        <ChevronDown size={14} className={`sm:h-[16px] sm:w-[16px] transition-transform ${isPaletteSettingsOpen ? 'rotate-180' : ''}`} />
                      </div>
                    </button>
                    {isPaletteSettingsOpen && (
                      <div className="px-3 py-2 space-y-2 sm:space-y-3 sm:px-4">
                        <div>
                          <label className="mb-2 block text-[10px] font-semibold uppercase tracking-wider text-white/40 sm:text-xs">Palette Size</label>
                          <div className="relative">
                            <select
                              value={paletteSize}
                              onChange={(e) => {
                                setPaletteSize(parseInt(e.target.value));
                                if (!isCameraActive && !uploadedImageUrl) {
                                  setPalette(defaultPalette.slice(0, parseInt(e.target.value)));
                                }
                              }}
                              className="glass-button w-full appearance-none rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-xs text-white outline-none backdrop-blur-xl transition hover:bg-white/10 focus:border-white/30 focus:bg-white/15 sm:px-4 sm:py-3 sm:text-sm"
                            >
                              <option value={4}>4 colors</option>
                              <option value={6}>6 colors</option>
                              <option value={8}>8 colors (recommended)</option>
                              <option value={10}>10 colors</option>
                              <option value={12}>12 colors</option>
                            </select>
                            <ChevronDown size={14} className="sm:h-[16px] sm:w-[16px] pointer-events-none absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 text-white/50" />
                          </div>
                        </div>
                        <div>
                          <label className="mb-2 block text-[10px] font-semibold uppercase tracking-wider text-white/40 sm:text-xs">Deduplication Sensitivity</label>
                          <div className="relative">
                            <select
                              value={dedupeSensitivity}
                              onChange={(e) => setDedupeSensitivity(e.target.value)}
                              className="glass-button w-full appearance-none rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-xs text-white outline-none backdrop-blur-xl transition hover:bg-white/10 focus:border-white/30 focus:bg-white/15 sm:px-4 sm:py-3 sm:text-sm"
                            >
                              <option value="low">Low (more similar colors)</option>
                              <option value="medium">Medium (balanced)</option>
                              <option value="high">High (more diverse)</option>
                            </select>
                            <ChevronDown size={14} className="sm:h-[16px] sm:w-[16px] pointer-events-none absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 text-white/50" />
                          </div>
                          <p className="mt-2 text-[10px] text-white/50 sm:text-xs">Applies when extracting a palette</p>
                        </div>
                      </div>
                    )}
                    <button
                      className="w-full rounded-xl px-3 py-2.5 text-left text-white/70 transition hover:bg-white/10 hover:text-white sm:px-4 sm:py-3"
                      onClick={() => setIsExportOptionsOpen(!isExportOptionsOpen)}
                    >
                      <div className="flex items-center justify-between gap-2 sm:gap-3">
                        <div className="flex items-center gap-2 sm:gap-3">
                          <Download size={16} className="sm:h-[18px] sm:w-[18px]" />
                          <span className="font-medium text-sm sm:text-base">Export Options</span>
                        </div>
                        <ChevronDown size={14} className={`sm:h-[16px] sm:w-[16px] transition-transform ${isExportOptionsOpen ? 'rotate-180' : ''}`} />
                      </div>
                    </button>
                    {isExportOptionsOpen && (
                      <div className="px-3 py-2 space-y-2 sm:px-4">
                        <div>
                          <label className="mb-2 block text-[10px] font-semibold uppercase tracking-wider text-white/40 sm:text-xs">Export From</label>
                          <div className="relative">
                            <select
                              value={exportSource}
                              onChange={(e) => setExportSource(e.target.value)}
                              className="glass-button w-full appearance-none rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-xs text-white outline-none backdrop-blur-xl transition hover:bg-white/10 focus:border-white/30 focus:bg-white/15 sm:px-4 sm:py-3 sm:text-sm"
                            >
                              <option value="current">Current Palette</option>
                              {savedPalettes.map((sp) => (
                                <option key={sp.id} value={sp.id}>{sp.name}</option>
                              ))}
                            </select>
                            <ChevronDown size={14} className="sm:h-[16px] sm:w-[16px] pointer-events-none absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 text-white/50" />
                          </div>
                        </div>
                        <button
                          className="w-full rounded-xl bg-white/10 px-3 py-2.5 text-left text-white transition hover:bg-white/18 text-xs sm:px-4 sm:py-3 sm:text-sm"
                          onClick={() => {
                            const sourcePalette = exportSource === 'current' ? palette : savedPalettes.find(p => p.id === exportSource)?.colors || palette;
                            const css = sourcePalette.map(c => `  --color-${c.hex.slice(1)}: ${c.hex};`).join('\n');
                            navigator.clipboard.writeText(`:root {\n${css}\n}`);
                            setExportMessage('CSS variables copied!');
                            setShowExportPopup(true);
                            window.setTimeout(() => setShowExportPopup(false), 2500);
                          }}
                        >
                          <span className="font-medium">Copy as CSS Variables</span>
                        </button>
                        <button
                          className="w-full rounded-xl bg-white/10 px-3 py-2.5 text-left text-white transition hover:bg-white/18 text-xs sm:px-4 sm:py-3 sm:text-sm"
                          onClick={() => {
                            const sourcePalette = exportSource === 'current' ? palette : savedPalettes.find(p => p.id === exportSource)?.colors || palette;
                            const json = JSON.stringify(sourcePalette.map(c => ({ hex: c.hex, rgb: c.rgb })), null, 2);
                            navigator.clipboard.writeText(json);
                            setExportMessage('JSON copied!');
                            setShowExportPopup(true);
                            window.setTimeout(() => setShowExportPopup(false), 2500);
                          }}
                        >
                          <span className="font-medium">Copy as JSON</span>
                        </button>
                        <button
                          className="w-full rounded-xl bg-white/10 px-3 py-2.5 text-left text-white transition hover:bg-white/18 text-xs sm:px-4 sm:py-3 sm:text-sm"
                          onClick={() => {
                            const sourcePalette = exportSource === 'current' ? palette : savedPalettes.find(p => p.id === exportSource)?.colors || palette;
                            const array = sourcePalette.map(c => c.hex).join(', ');
                            navigator.clipboard.writeText(`[${array}]`);
                            setExportMessage('Array copied!');
                            setShowExportPopup(true);
                            window.setTimeout(() => setShowExportPopup(false), 2500);
                          }}
                        >
                          <span className="font-medium">Copy as Array</span>
                        </button>
                        <button
                          className="w-full rounded-xl bg-white/10 px-3 py-2.5 text-left text-white transition hover:bg-white/18 text-xs sm:px-4 sm:py-3 sm:text-sm"
                          onClick={() => {
                            const sourcePalette = exportSource === 'current' ? palette : savedPalettes.find(p => p.id === exportSource)?.colors || palette;
                            const tailwind = sourcePalette.map(c => `bg-[${c.hex}]`).join(' ');
                            navigator.clipboard.writeText(tailwind);
                            setExportMessage('Tailwind classes copied!');
                            setShowExportPopup(true);
                            window.setTimeout(() => setShowExportPopup(false), 2500);
                          }}
                        >
                          <span className="font-medium">Copy as Tailwind Classes</span>
                        </button>
                      </div>
                    )}
                    <button
                      className="w-full rounded-xl px-3 py-2.5 text-left text-white/70 transition hover:bg-white/10 hover:text-white sm:px-4 sm:py-3"
                      onClick={() => setIsPreferencesOpen(!isPreferencesOpen)}
                    >
                      <div className="flex items-center justify-between gap-2 sm:gap-3">
                        <div className="flex items-center gap-2 sm:gap-3">
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-white/90 sm:h-[18px] sm:w-[18px]">
                            <circle cx="12" cy="12" r="3"></circle>
                            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                          </svg>
                          <span className="font-medium text-sm sm:text-base">Preferences</span>
                        </div>
                        <ChevronDown size={14} className={`sm:h-[16px] sm:w-[16px] transition-transform ${isPreferencesOpen ? 'rotate-180' : ''}`} />
                      </div>
                    </button>
                    {isPreferencesOpen && (
                      <div className="px-3 py-2 space-y-2 sm:space-y-3 sm:px-4">
                        <div>
                          <label className="mb-2 block text-[10px] font-semibold uppercase tracking-wider text-white/40 sm:text-xs">Color Format</label>
                          <div className="relative">
                            <select
                              value={colorFormat}
                              onChange={(e) => setColorFormat(e.target.value)}
                              className="glass-button w-full appearance-none rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-xs text-white outline-none backdrop-blur-xl transition hover:bg-white/10 focus:border-white/30 focus:bg-white/15 sm:px-4 sm:py-3 sm:text-sm"
                            >
                              <option value="hex-rgb">HEX + RGB</option>
                              <option value="hex">HEX only</option>
                              <option value="rgb">RGB only</option>
                              <option value="hsl">HSL</option>
                            </select>
                            <ChevronDown size={14} className="sm:h-[16px] sm:w-[16px] pointer-events-none absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 text-white/50" />
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          <label className="text-xs text-white/80 sm:text-sm">Auto-save palettes</label>
                          <button
                            onClick={() => setAutoSave(!autoSave)}
                            className={`relative h-5 w-10 rounded-full transition-colors duration-200 sm:h-6 sm:w-11 ${autoSave ? 'bg-emerald-500' : 'bg-white/20'}`}
                          >
                            <span className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform duration-200 sm:top-1 sm:left-1 ${autoSave ? 'translate-x-5' : 'translate-x-0'}`} />
                          </button>
                        </div>
                        <button
                          className="w-full rounded-xl bg-white/10 px-3 py-2.5 text-left text-white transition hover:bg-white/18 text-xs sm:px-4 sm:py-3 sm:text-sm"
                          onClick={() => {
                            localStorage.removeItem('coloris-saved-palettes');
                            setSavedPalettes([]);
                            setMessage('All data cleared');
                          }}
                        >
                          <span className="font-medium">Clear All Data</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="mt-8 border-t border-white/10 pt-6">
                    <p className="mb-4 px-4 text-xs font-semibold uppercase tracking-wider text-white/40">Saved Palettes</p>
                    <div className="space-y-2">
                      {savedPalettes.length === 0 ? (
                        <p className="px-4 py-3 text-sm text-white/40">No saved palettes yet</p>
                      ) : (
                        savedPalettes.map((savedPalette) => (
                          <div
                            key={savedPalette.id}
                            className="rounded-xl border border-white/10 bg-white/5 p-3 transition hover:bg-white/10 cursor-pointer active:scale-[0.98]"
                            onClick={() => setSelectedPalette(savedPalette)}
                          >
                            <div className="mb-2 flex items-center justify-between">
                              <span className="text-sm font-medium text-white truncate pr-2">{savedPalette.name}</span>
                              <button
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/40 transition hover:bg-white/10 hover:text-white/70"
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deletePalette(savedPalette.id);
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                            <div className="flex gap-1">
                              {savedPalette.colors.slice(0, 6).map((color) => (
                                <div
                                  key={color.hex}
                                  className="h-5 w-5 sm:h-6 sm:w-6 rounded-full border border-white/20"
                                  style={{ backgroundColor: color.hex }}
                                  title={color.hex}
                                />
                              ))}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="mt-8 border-t border-white/10 pt-4 sm:pt-6">
                    <p className="mb-4 px-3 text-[10px] font-semibold uppercase tracking-wider text-white/40 sm:px-4 sm:text-xs">About</p>
                    <div className="space-y-1">
                      <button className="w-full rounded-xl px-3 py-2.5 text-left text-white/70 transition hover:bg-white/10 hover:text-white sm:px-4 sm:py-3">
                        <span className="font-medium text-sm sm:text-base">Version 1.0.0</span>
                      </button>
                      <button
                        className="w-full rounded-xl px-3 py-2.5 text-left text-white/70 transition hover:bg-white/10 hover:text-white sm:px-4 sm:py-3"
                        onClick={() => setShowPrivacyModal(true)}
                      >
                        <span className="font-medium text-sm sm:text-base">Privacy Policy</span>
                      </button>
                      <button
                        className="w-full rounded-xl px-3 py-2.5 text-left text-white/70 transition hover:bg-white/10 hover:text-white sm:px-4 sm:py-3"
                        onClick={() => setShowLicenseModal(true)}
                      >
                        <span className="font-medium text-sm sm:text-base">License</span>
                      </button>
                    </div>
                  </div>
                </nav>

                <div className="border-t border-white/10 p-3 sm:p-6">
                  <p className="mb-3 text-center text-[10px] text-white/40 sm:text-xs">Developer</p>
                  <div className="flex items-center justify-center gap-2 sm:gap-3">
                    <a
                      href="https://github.com/Shubham-Mohite7"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="glass-button flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white sm:h-9 sm:w-9"
                      aria-label="GitHub"
                    >
                      <Github size={16} className="sm:h-[18px] sm:w-[18px]" />
                    </a>
                    <a
                      href="https://x.com/zuckify"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="glass-button flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white sm:h-9 sm:w-9"
                      aria-label="X (Twitter)"
                    >
                      <X size={16} className="sm:h-[18px] sm:w-[18px]" />
                    </a>
                    <a
                      href="https://www.linkedin.com/in/elite-shubham"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="glass-button flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white sm:h-9 sm:w-9"
                      aria-label="LinkedIn"
                    >
                      <Linkedin size={16} className="sm:h-[18px] sm:w-[18px]" />
                    </a>
                    <a
                      href="https://www.mohite.online"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="glass-button flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white sm:h-9 sm:w-9"
                      aria-label="Portfolio"
                    >
                      <Globe size={16} className="sm:h-[18px] sm:w-[18px]" />
                    </a>
                  </div>
                  <p className="mt-3 text-center text-[9px] text-white/30 sm:text-[10px]">Coloris by Shubham</p>
                </div>
              </div>
            </aside>
          </>
        )}

        {selectedPalette && (
          <>
            <div
              className="pointer-events-auto fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity"
              onClick={() => setSelectedPalette(null)}
            />
            <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
              <div className="glass-panel w-full max-w-md rounded-2xl p-5 sm:p-6 shadow-2xl animate-rise bg-black/80 backdrop-blur-3xl max-h-[90vh] overflow-y-auto">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="text-xl font-bold text-white">{selectedPalette.name}</h3>
                  <button
                    className="glass-button inline-flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/18 hover:text-white"
                    type="button"
                    onClick={() => setSelectedPalette(null)}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {selectedPalette.colors.map((color, index) => {
                    const displayColor = toDisplayColor(color, colorFormat);
                    const darkText = getLuminance(displayColor) > 0.62;
                    return (
                      <button
                        key={color.hex}
                        className="group relative overflow-hidden rounded-xl border border-white/20 p-3 text-left transition hover:-translate-y-1 hover:shadow-glow focus:outline-none focus:ring-2 focus:ring-white/70"
                        type="button"
                        onClick={() => copyColor(color)}
                        style={{ backgroundColor: color.hex }}
                        aria-label={`Copy ${color.hex}`}
                        aria-describedby={`saved-contrast-${index}`}
                      >
                        <div className={`relative z-10 ${darkText ? 'text-black' : 'text-white/95'}`}>
                          <p className="text-sm font-bold uppercase">{displayColor.displayValue}</p>
                          {(colorFormat === 'hex-rgb' || colorFormat === 'hex') && (
                            <p className={`mt-1 text-xs ${darkText ? 'text-black/62' : 'text-white/80'}`}>RGB {color.rgb}</p>
                          )}
                          <ContrastBadges color={displayColor} id={`saved-contrast-${index}`} />
                        </div>
                        <div className={`absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full ${darkText ? 'bg-black/12' : 'bg-black/30'}`}>
                          {copiedHex === color.hex ? <Check size={12} /> : <Copy size={11} />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        )}

        {showPrivacyModal && (
          <>
            <div
              className="pointer-events-auto fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity"
              onClick={() => setShowPrivacyModal(false)}
            />
            <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
              <div className="glass-panel w-full max-w-md rounded-2xl p-5 sm:p-6 shadow-2xl animate-rise bg-black/80 backdrop-blur-3xl max-h-[90vh] overflow-y-auto">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="text-xl font-bold text-white">Privacy Policy</h3>
                  <button
                    className="glass-button inline-flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/18 hover:text-white"
                    type="button"
                    onClick={() => setShowPrivacyModal(false)}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
                </div>
                <div className="space-y-4 text-sm text-white/80">
                  <div className="border-b border-white/10 pb-3">
                    <h4 className="font-semibold text-white mb-2">1. Data Collection & Processing</h4>
                    <p className="text-white/70 leading-relaxed">Coloris operates entirely on your device. Camera feed is processed locally for real-time color extraction. No images, video, or color data are transmitted to external servers or stored remotely.</p>
                  </div>
                  <div className="border-b border-white/10 pb-3">
                    <h4 className="font-semibold text-white mb-2">2. Local Storage</h4>
                    <p className="text-white/70 leading-relaxed">Saved color palettes are stored exclusively in your browser&apos;s localStorage. This data remains on your device and is never accessed by or transmitted to our servers.</p>
                  </div>
                  <div className="border-b border-white/10 pb-3">
                    <h4 className="font-semibold text-white mb-2">3. Camera Permissions</h4>
                    <p className="text-white/70 leading-relaxed">Camera access is requested solely for the purpose of live color extraction. The feed is never recorded, stored, or transmitted. You may revoke camera access at any time through your browser settings.</p>
                  </div>
                  <div className="border-b border-white/10 pb-3">
                    <h4 className="font-semibold text-white mb-2">4. Third-Party Services</h4>
                    <p className="text-white/70 leading-relaxed">Coloris does not integrate with third-party analytics services, tracking tools, or advertising networks. No data is shared with external parties.</p>
                  </div>
                  <div>
                    <h4 className="font-semibold text-white mb-2">5. Data Retention & Deletion</h4>
                    <p className="text-white/70 leading-relaxed">You may delete all saved palettes at any time through the application&apos;s settings. Clearing browser data will remove all locally stored information.</p>
                  </div>
                  <p className="text-xs text-white/40 pt-2">Effective Date: July 6, 2026 | Version: 1.0</p>
                </div>
              </div>
            </div>
          </>
        )}

        {showLicenseModal && (
          <>
            <div
              className="pointer-events-auto fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity"
              onClick={() => setShowLicenseModal(false)}
            />
            <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
              <div className="glass-panel w-full max-w-md rounded-2xl p-5 sm:p-6 shadow-2xl animate-rise bg-black/80 backdrop-blur-3xl max-h-[90vh] overflow-y-auto">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="text-xl font-bold text-white">License</h3>
                  <button
                    className="glass-button inline-flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/18 hover:text-white"
                    type="button"
                    onClick={() => setShowLicenseModal(false)}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
                </div>
                <div className="space-y-4 text-sm text-white/80">
                  <p><strong className="text-white">MIT License</strong></p>
                  <p className="text-xs">Copyright (c) 2026 Shubham Mohite</p>
                  <p className="text-xs">Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the &quot;Software&quot;), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:</p>
                  <p className="text-xs">The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.</p>
                  <p className="text-xs">THE SOFTWARE IS PROVIDED &quot;AS IS&quot;, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.</p>
                </div>
              </div>
            </div>
          </>
        )}

        <div className="pointer-events-auto relative z-10 flex min-h-[calc(100dvh-160px)] w-full items-center justify-center sm:min-h-[calc(100dvh-200px)]"></div>

        {showTutorial && (
          <div className="pointer-events-auto fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
            <div className="pointer-events-auto mx-auto w-full max-w-lg">
              <div className="glass-panel rounded-2xl p-6 shadow-2xl animate-rise bg-black/80 backdrop-blur-3xl">
                <div className="mb-4 flex items-start justify-between">
                  <div>
                    <h3 className="text-lg font-bold text-white sm:text-xl">Welcome to Colōris</h3>
                    <p className="mt-1 text-xs text-white/60 sm:text-sm">Extract elegant color palettes in real-time</p>
                  </div>
                  <button
                    className="glass-button inline-flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/18 hover:text-white"
                    type="button"
                    onClick={() => setShowTutorial(false)}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
                </div>
                <div className="space-y-4 text-sm text-white/80">
                  <div className="flex items-start gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10">
                      <Camera size={16} className="text-white/90" />
                    </div>
                    <div>
                      <p className="font-semibold text-white">Start Camera</p>
                      <p className="mt-1 text-xs text-white/60">Enable camera to extract colors from your surroundings</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10">
                      <Focus size={16} className="text-white/90" />
                    </div>
                    <div>
                      <p className="font-semibold text-white">Tap to Sample</p>
                      <p className="mt-1 text-xs text-white/60">Tap anywhere on the video to pick a specific color</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10">
                      <Save size={16} className="text-white/90" />
                    </div>
                    <div>
                      <p className="font-semibold text-white">Save Palettes</p>
                      <p className="mt-1 text-xs text-white/60">Save your favorite palettes for later use</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10">
                      <Download size={16} className="text-white/90" />
                    </div>
                    <div>
                      <p className="font-semibold text-white">Export Colors</p>
                      <p className="mt-1 text-xs text-white/60">Copy as CSS, JSON, Array, or Tailwind classes</p>
                    </div>
                  </div>
                </div>
                <div className="mt-6 flex items-center justify-between gap-3">
                  <button
                    className="glass-button flex-1 rounded-xl px-4 py-2.5 text-xs font-semibold text-white/70 transition hover:bg-white/10 hover:text-white sm:text-sm"
                    type="button"
                    onClick={() => setShowTutorial(false)}
                  >
                    Skip
                  </button>
                  <button
                    className="glass-button flex-1 rounded-xl bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/18 sm:text-sm"
                    type="button"
                    onClick={() => {
                      setShowTutorial(false);
                      toggleCamera();
                    }}
                  >
                    Get Started
                  </button>
                </div>
                <p className="mt-4 text-center text-[10px] text-white/40">Auto-dismiss in 10 seconds</p>
              </div>
            </div>
          </div>
        )}

        <div className="pointer-events-auto fixed inset-x-0 bottom-0 z-20 px-3 pb-[calc(12px+env(safe-area-inset-bottom))] sm:px-5 sm:pb-[calc(20px+env(safe-area-inset-bottom))]">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 sm:gap-3">
            {showSavePopup && (
              <div className="mx-auto max-w-4xl animate-rise">
                <div className="glass-button mx-auto flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-white shadow-glow">
                  <Check size={16} className="text-emerald-400" />
                  <span>Palette saved! Access it from the sidebar</span>
                </div>
              </div>
            )}

            <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-2 rounded-full border border-white/12 bg-black/24 p-1.5 shadow-glass backdrop-blur-3xl md:hidden">
              <div className="flex min-w-0 items-center gap-1.5 px-1.5">
                <span className={`h-2 w-2 shrink-0 rounded-full ${status.tone} ${status.pulse ? 'animate-breathe' : ''}`} />
                <span className="truncate text-[11px] font-semibold text-white/78">{status.label}</span>
              </div>
              {!showUploadedImage && (
                <span className="shrink-0 text-[10px] font-semibold text-white/44">{capturedAt ? `Saved ${capturedAt}` : 'Tap video to pick'}</span>
              )}
            </div>

            {showExportPopup && (
              <div className="mx-auto max-w-4xl animate-rise">
                <div className="glass-button mx-auto flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-white shadow-glow">
                  <Check size={16} className="text-emerald-400" />
                  <span>{exportMessage}</span>
                </div>
              </div>
            )}

            <div className="glass-panel rounded-[20px] p-2 sm:rounded-[24px] sm:p-2.5 md:rounded-[28px] md:p-3">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 px-0.5 text-[9px] font-bold uppercase tracking-[0.15em] text-white/48 sm:text-[10px] md:text-[11px]">
                  <Focus size={10} className="sm:h-[12px] sm:w-[12px]" />
                  <span>{showUploadedImage ? 'Image palette' : 'Live palette'}</span>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2">
                  <button
                    className="glass-button inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-bold text-white transition hover:bg-white/18 active:scale-[0.98] sm:h-9 sm:gap-1.5 sm:px-3 sm:text-xs md:h-11 md:gap-2 md:px-4 md:text-sm"
                    type="button"
                    onClick={captureFrame}
                    disabled={!isCameraActive}
                  >
                    <ImageDown size={13} className="sm:w-[15px] md:w-[17px]" />
                    <span className="hidden sm:inline md:inline">Capture</span>
                  </button>

                  <button
                    className="glass-button inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-bold text-white transition hover:bg-white/18 active:scale-[0.98] sm:h-9 sm:gap-1.5 sm:px-3 sm:text-xs md:h-11 md:gap-2 md:px-4 md:text-sm"
                    type="button"
                    onClick={savePalette}
                  >
                    <Save size={13} className="sm:w-[15px] md:w-[17px]" />
                    <span className="hidden sm:inline md:inline">Save</span>
                  </button>

                  <button
                    className="glass-button inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-bold text-white transition hover:bg-white/18 active:scale-[0.98] disabled:opacity-50 sm:h-9 sm:px-3 sm:text-xs md:h-11 md:gap-2 md:px-4 md:text-sm"
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isImageLoading}
                    aria-label="Upload image"
                  >
                    <ImagePlus size={13} className="sm:w-[15px] md:w-[17px]" />
                    <span className="sm:hidden">Upload</span>
                    <span className="hidden sm:inline">Upload image</span>
                  </button>

                  <button
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-extrabold text-black shadow-glow transition active:scale-[0.98] sm:h-9 sm:gap-1.5 sm:px-3 sm:text-xs md:h-11 md:gap-2 md:px-5 md:text-sm ${
                      isCameraActive || isStarting ? 'bg-white' : 'bg-[#f5f2e8]'
                    }`}
                    type="button"
                    onClick={toggleCamera}
                    disabled={isImageLoading}
                  >
                    {isStarting ? <Loader2 className="animate-spin" size={13} /> : isCameraActive ? <CameraOff size={13} /> : <Camera size={13} />}
                    <span className="hidden sm:inline md:inline">{isCameraActive || isStarting ? 'Stop Camera' : 'Start Camera'}</span>
                    <span className="sm:hidden">{isCameraActive || isStarting ? 'Stop' : 'Start'}</span>
                  </button>
                </div>
              </div>

              <div className="grid max-h-[55dvh] grid-cols-2 gap-2 overflow-y-auto max-md:max-h-[min(55dvh,max(64px,calc(100dvh_-_220px)))] sm:max-md:max-h-[min(55dvh,max(64px,calc(100dvh_-_260px)))] sm:gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
                {palette.map((color, index) => {
                  const displayColor = toDisplayColor(color, colorFormat);
                  const darkText = getLuminance(displayColor) > 0.62;
                  return (
                    <button
                      key={`${color.hex}-${index}`}
                      className="swatch-shine group relative min-h-[80px] overflow-hidden rounded-xl border border-white/20 p-2 text-left shadow-glass transition duration-300 hover:-translate-y-1 hover:shadow-glow focus:outline-none focus:ring-2 focus:ring-white/70 sm:min-h-[90px] sm:rounded-2xl sm:p-2.5 md:min-h-[100px] md:rounded-2xl md:p-3 sm:min-h-[110px] sm:rounded-3xl sm:p-3"
                      type="button"
                      onClick={() => copyColor(color)}
                      style={{ backgroundColor: color.hex }}
                      aria-label={`Copy ${color.hex}`}
                      aria-describedby={`palette-contrast-${index}`}
                    >
                      <div className={`relative z-10 flex h-full flex-col justify-between ${darkText ? 'text-black' : 'text-white/95'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.1em] ${
                              darkText ? 'bg-black/12 text-black/74' : 'bg-black/30 text-white/90'
                            }`}
                          >
                            {color.source === 'picked' ? 'Picked' : `0${index + 1}`}
                          </span>
                          <span className={`grid h-6 w-6 place-items-center rounded-full ${darkText ? 'bg-black/12' : 'bg-black/30'}`}>
                            {copiedHex === color.hex ? <Check size={12} /> : <Copy size={11} />}
                          </span>
                        </div>

                        <div>
                          <p className="text-xs font-extrabold uppercase tracking-normal sm:text-sm md:text-base lg:text-xl">{displayColor.displayValue}</p>
                          {(colorFormat === 'hex-rgb' || colorFormat === 'hex') && (
                            <p className={`mt-0.5 text-[9px] font-bold sm:text-[10px] md:text-xs ${darkText ? 'text-black/62' : 'text-white/80'}`}>RGB {color.rgb}</p>
                          )}
                          <ContrastBadges color={displayColor} id={`palette-contrast-${index}`} />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <p role="status" aria-live={isCameraActive ? 'off' : 'polite'} className="mt-2 break-words px-0.5 text-xs font-semibold text-white/80">
                {message}
              </p>

              {!showUploadedImage && (
                <div className="mt-2 flex items-center justify-between gap-2 px-0.5 text-[10px] font-semibold text-white/46 sm:text-xs">
                  <span className="inline-flex items-center gap-1">
                    <MousePointer2 size={11} />
                    Click or tap the camera feed to pin a color
                  </span>
                  <span className="hidden sm:inline-flex sm:items-center sm:gap-1.5">
                    <Download size={12} />
                    {capturedAt ? `Last capture ${capturedAt}` : 'PNG capture ready'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

export default App;
