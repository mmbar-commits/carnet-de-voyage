export type VideoAspect = 'portrait' | 'landscape';
export type VideoMusicMode = 'piano' | 'acoustic' | 'custom' | 'none';

export interface SouvenirSceneInput {
  id: string;
  dayNumber: number;
  dayLabel: string;
  title: string;
  caption: string;
  mediaHint: 'photo' | 'video';
  file?: File;
  previewUrl?: string;
  mediaType?: 'image' | 'video';
  videoDurationSec?: number;
}

export interface SouvenirVideoConfig {
  aspect: VideoAspect;
  music: VideoMusicMode;
  customAudioFile?: File;
  monogramTop: string;
  monogramBottom: string;
  tripTitle: string;
  destination: string;
  dateRange: string;
  travelers: string;
  closingQuote: string;
  statsLine: string;
  lang: 'fr' | 'en';
}

export interface SouvenirRenderResult {
  blob: Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
}

interface LoadedScene {
  scene: SouvenirSceneInput;
  durationSec: number;
  img?: HTMLImageElement;
  video?: HTMLVideoElement;
  panDir: number;
}

function pickSupportedMimeType(): { mimeType: string; extension: 'mp4' | 'webm' } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', extension: 'webm' };
  }
  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', extension: 'webm' };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = url;
  });
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    const onReady = () => {
      cleanup();
      resolve(video);
    };
    const onErr = () => {
      cleanup();
      reject(new Error('Video load failed'));
    };
    const cleanup = () => {
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onErr);
    };
    video.addEventListener('loadeddata', onReady);
    video.addEventListener('error', onErr);
    video.src = url;
    video.load();
  });
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        let trimmed = rest;
        while (trimmed.length > 3 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
          trimmed = trimmed.slice(0, -1).trimEnd();
        }
        lines.push(trimmed === rest ? trimmed : `${trimmed}…`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement,
  sw: number,
  sh: number,
  cw: number,
  ch: number,
  scale = 1,
  offsetXRatio = 0,
  offsetYRatio = 0
) {
  if (!sw || !sh) return;
  const baseScale = Math.max(cw / sw, ch / sh) * scale;
  const dw = sw * baseScale;
  const dh = sh * baseScale;
  const dx = (cw - dw) / 2 + offsetXRatio * (dw - cw) * 0.35;
  const dy = (ch - dh) / 2 + offsetYRatio * (dh - ch) * 0.35;
  ctx.drawImage(source, dx, dy, dw, dh);
}

function drawIntroFrame(
  ctx: CanvasRenderingContext2D,
  cw: number,
  ch: number,
  config: SouvenirVideoConfig,
  progress: number
) {
  const isPortrait = ch > cw;
  const fade =
    progress < 0.18
      ? progress / 0.18
      : progress > 0.82
        ? (1 - progress) / 0.18
        : 1;

  // Deep Ivy Green background
  const bgGrad = ctx.createLinearGradient(0, 0, cw, ch);
  bgGrad.addColorStop(0, '#102F22');
  bgGrad.addColorStop(0.5, '#143B2B');
  bgGrad.addColorStop(1, '#0E291E');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, cw, ch);

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, fade));

  // Delicate brass inset frame
  const pad = Math.round(Math.min(cw, ch) * 0.055);
  ctx.strokeStyle = 'rgba(179, 146, 88, 0.45)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, pad, pad, cw - pad * 2, ch - pad * 2, 24);
  ctx.stroke();

  const centerX = cw / 2;
  const centerY = ch / 2;

  // Monogram badge
  const monoSize = isPortrait ? 92 : 84;
  const monoY = centerY - (isPortrait ? 180 : 140);
  ctx.fillStyle = 'rgba(250, 248, 244, 0.06)';
  ctx.strokeStyle = 'rgba(179, 146, 88, 0.85)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, centerX - monoSize / 2, monoY, monoSize, monoSize, 20);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FAF8F4';
  ctx.font = '500 22px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(config.monogramTop, centerX, monoY + monoSize * 0.34);

  ctx.fillStyle = '#B39258';
  ctx.fillRect(centerX - 20, monoY + monoSize * 0.5, 40, 1.5);

  ctx.fillStyle = '#D7BD8A';
  ctx.font = '400 18px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(config.monogramBottom, centerX, monoY + monoSize * 0.68);

  // Eyebrow
  ctx.fillStyle = '#D7BD8A';
  ctx.font = '500 16px Inter, -apple-system, sans-serif';
  ctx.fillText(
    (config.lang === 'fr' ? 'CARNET DE VOYAGE · SOUVENIR' : 'TRAVEL JOURNAL · SOUVENIR'),
    centerX,
    monoY + monoSize + 44
  );

  // Trip Title
  ctx.fillStyle = '#FAF8F4';
  const titleSize = isPortrait ? 58 : 60;
  ctx.font = `500 ${titleSize}px "Cormorant Garamond", Georgia, serif`;
  const titleLines = wrapText(ctx, config.tripTitle, cw - pad * 3.2, 2);
  let textY = monoY + monoSize + 104;
  for (const line of titleLines) {
    ctx.fillText(line, centerX, textY);
    textY += titleSize * 1.12;
  }

  // Destination & dates
  ctx.fillStyle = 'rgba(250, 248, 244, 0.8)';
  ctx.font = '300 22px Inter, -apple-system, sans-serif';
  ctx.fillText(`${config.destination} · ${config.dateRange}`, centerX, textY + 18);

  if (config.travelers) {
    ctx.fillStyle = '#D7BD8A';
    ctx.font = '400 19px Inter, -apple-system, sans-serif';
    ctx.fillText(config.travelers, centerX, textY + 56);
  }

  ctx.restore();
}

function drawSceneFrame(
  ctx: CanvasRenderingContext2D,
  cw: number,
  ch: number,
  loaded: LoadedScene,
  progress: number
) {
  const isPortrait = ch > cw;
  const fade =
    progress < 0.12
      ? progress / 0.12
      : progress > 0.88
        ? (1 - progress) / 0.12
        : 1;

  // Base dark backdrop
  ctx.fillStyle = '#0F251C';
  ctx.fillRect(0, 0, cw, ch);

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, fade));

  if (loaded.video && loaded.video.videoWidth > 0) {
    drawCover(
      ctx,
      loaded.video,
      loaded.video.videoWidth,
      loaded.video.videoHeight,
      cw,
      ch,
      1.02
    );
  } else if (loaded.img && loaded.img.naturalWidth > 0) {
    // Smooth Ken Burns zoom + subtle pan
    const scale = 1.0 + progress * 0.085;
    const panX = (progress - 0.5) * loaded.panDir * 0.6;
    drawCover(
      ctx,
      loaded.img,
      loaded.img.naturalWidth,
      loaded.img.naturalHeight,
      cw,
      ch,
      scale,
      panX,
      0
    );
  }

  // Editorial bottom gradient scrim
  const scrimH = Math.round(ch * (isPortrait ? 0.36 : 0.42));
  const grad = ctx.createLinearGradient(0, ch - scrimH, 0, ch);
  grad.addColorStop(0, 'rgba(14, 38, 28, 0)');
  grad.addColorStop(0.42, 'rgba(14, 38, 28, 0.58)');
  grad.addColorStop(1, 'rgba(14, 38, 28, 0.88)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, ch - scrimH, cw, scrimH);

  // Day pill + Title + Caption
  const padX = Math.round(cw * 0.075);
  const bottomMargin = Math.round(ch * (isPortrait ? 0.075 : 0.085));

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  const captionFontSize = isPortrait ? 23 : 22;
  ctx.font = `300 ${captionFontSize}px Inter, -apple-system, sans-serif`;
  const captionLines = loaded.scene.caption
    ? wrapText(ctx, loaded.scene.caption, cw - padX * 2, 2)
    : [];

  const titleFontSize = isPortrait ? 46 : 44;
  ctx.font = `500 ${titleFontSize}px "Cormorant Garamond", Georgia, serif`;
  const titleLines = wrapText(ctx, loaded.scene.title, cw - padX * 2, 2);

  let cursorY = ch - bottomMargin;
  if (captionLines.length > 0) {
    ctx.fillStyle = 'rgba(250, 248, 244, 0.88)';
    ctx.font = `300 ${captionFontSize}px Inter, -apple-system, sans-serif`;
    for (let i = captionLines.length - 1; i >= 0; i -= 1) {
      ctx.fillText(captionLines[i], padX, cursorY);
      cursorY -= captionFontSize * 1.38;
    }
    cursorY -= 8;
  }

  ctx.fillStyle = '#FAF8F4';
  ctx.font = `500 ${titleFontSize}px "Cormorant Garamond", Georgia, serif`;
  for (let i = titleLines.length - 1; i >= 0; i -= 1) {
    ctx.fillText(titleLines[i], padX, cursorY);
    cursorY -= titleFontSize * 1.12;
  }

  // Brass Day Pill above title
  const pillText = loaded.scene.dayLabel.toUpperCase();
  ctx.font = '600 15px Inter, -apple-system, sans-serif';
  const pillW = ctx.measureText(pillText).width + 26;
  const pillH = 30;
  const pillY = cursorY - 22;
  ctx.fillStyle = 'rgba(179, 146, 88, 0.92)';
  drawRoundedRect(ctx, padX, pillY, pillW, pillH, 15);
  ctx.fill();
  ctx.fillStyle = '#143B2B';
  ctx.textBaseline = 'middle';
  ctx.fillText(pillText, padX + 13, pillY + pillH / 2 + 0.5);

  ctx.restore();
}

function drawOutroFrame(
  ctx: CanvasRenderingContext2D,
  cw: number,
  ch: number,
  config: SouvenirVideoConfig,
  progress: number
) {
  const isPortrait = ch > cw;
  const fade =
    progress < 0.2
      ? progress / 0.2
      : progress > 0.85
        ? (1 - progress) / 0.15
        : 1;

  const bgGrad = ctx.createLinearGradient(0, 0, cw, ch);
  bgGrad.addColorStop(0, '#102F22');
  bgGrad.addColorStop(1, '#143B2B');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, cw, ch);

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, fade));

  const pad = Math.round(Math.min(cw, ch) * 0.055);
  ctx.strokeStyle = 'rgba(179, 146, 88, 0.45)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, pad, pad, cw - pad * 2, ch - pad * 2, 24);
  ctx.stroke();

  const centerX = cw / 2;
  const centerY = ch / 2;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Closing quote
  const quoteSize = isPortrait ? 40 : 42;
  ctx.fillStyle = '#FAF8F4';
  ctx.font = `italic 400 ${quoteSize}px "Cormorant Garamond", Georgia, serif`;
  const quoteText = config.closingQuote
    ? `« ${config.closingQuote} »`
    : config.tripTitle;
  const quoteLines = wrapText(ctx, quoteText, cw - pad * 3.2, 3);
  let y = centerY - ((quoteLines.length - 1) * quoteSize * 1.2) / 2 - 28;
  for (const line of quoteLines) {
    ctx.fillText(line, centerX, y);
    y += quoteSize * 1.22;
  }

  // Brass divider
  ctx.fillStyle = '#B39258';
  ctx.fillRect(centerX - 36, y + 10, 72, 1.5);

  // Stats line
  ctx.fillStyle = '#D7BD8A';
  ctx.font = '400 20px Inter, -apple-system, sans-serif';
  ctx.fillText(config.statsLine, centerX, y + 48);

  // Signature
  ctx.fillStyle = 'rgba(250, 248, 244, 0.6)';
  ctx.font = '500 14px Inter, -apple-system, sans-serif';
  ctx.fillText('CARNET DE VOYAGE', centerX, ch - pad - 44);

  ctx.restore();
}

async function createSoundtrackTrack(
  music: VideoMusicMode,
  totalDurationSec: number,
  customAudioFile?: File,
  playToSpeakers = false
): Promise<{
  audioTrack?: MediaStreamTrack;
  cleanup: () => void;
}> {
  if (music === 'none') {
    return { cleanup: () => {} };
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return { cleanup: () => {} };
  }

  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.001, ctx.currentTime);
  master.gain.linearRampToValueAtTime(0.28, ctx.currentTime + 1.2);
  const fadeOutStart = Math.max(ctx.currentTime + 1.5, ctx.currentTime + totalDurationSec - 2.2);
  master.gain.setValueAtTime(0.28, fadeOutStart);
  master.gain.linearRampToValueAtTime(0.001, ctx.currentTime + totalDurationSec);

  const dest = ctx.createMediaStreamDestination();
  master.connect(dest);
  if (playToSpeakers) {
    master.connect(ctx.destination);
  }

  const nodesToStop: AudioScheduledSourceNode[] = [];

  if (music === 'custom' && customAudioFile) {
    try {
      const arrayBuf = await customAudioFile.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const src = ctx.createBufferSource();
      src.buffer = decoded;
      src.loop = true;
      src.connect(master);
      src.start(ctx.currentTime);
      src.stop(ctx.currentTime + totalDurationSec + 0.2);
      nodesToStop.push(src);
    } catch {
      // Fallback to silent if audio decode fails
    }
  } else {
    // Gentle procedural warm chords (Piano d'hiver / Balade douce)
    const chords =
      music === 'acoustic'
        ? [
            [293.66, 369.99, 440.0, 587.33], // D maj
            [246.94, 369.99, 440.0, 493.88], // Bm7
            [196.0, 293.66, 392.0, 493.88], // G maj
            [220.0, 329.63, 440.0, 554.37], // A maj
          ]
        : [
            [261.63, 329.63, 392.0, 493.88], // C maj7
            [220.0, 261.63, 329.63, 392.0], // Am7
            [174.61, 261.63, 329.63, 440.0], // F maj7
            [196.0, 246.94, 293.66, 392.0], // G6
          ];

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = music === 'acoustic' ? 1400 : 1100;
    filter.connect(master);

    const stepSec = music === 'acoustic' ? 0.5 : 0.65;
    const totalNotes = Math.ceil(totalDurationSec / stepSec);
    const startT = ctx.currentTime + 0.05;

    for (let i = 0; i < totalNotes; i += 1) {
      const chord = chords[Math.floor(i / 4) % chords.length];
      const freq = chord[i % chord.length];
      const t = startT + i * stepSec;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = music === 'acoustic' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);

      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.32, t + 0.05);
      env.gain.exponentialRampToValueAtTime(0.001, t + stepSec * 2.4);

      osc.connect(env);
      env.connect(filter);
      osc.start(t);
      osc.stop(t + stepSec * 2.6);
      nodesToStop.push(osc);
    }
  }

  return {
    audioTrack: dest.stream.getAudioTracks()[0],
    cleanup: () => {
      for (const n of nodesToStop) {
        try {
          n.stop();
        } catch {
          // ignore
        }
      }
      void ctx.close().catch(() => {});
    },
  };
}

export async function renderSouvenirVideo(opts: {
  canvas: HTMLCanvasElement;
  scenes: SouvenirSceneInput[];
  config: SouvenirVideoConfig;
  record: boolean;
  signal?: AbortSignal;
  onProgress?: (pct: number, label: string) => void;
}): Promise<SouvenirRenderResult | null> {
  const { canvas, scenes, config, record, signal, onProgress } = opts;
  const isFr = config.lang === 'fr';
  const cw = config.aspect === 'portrait' ? 720 : 1280;
  const ch = config.aspect === 'portrait' ? 1280 : 720;
  canvas.width = cw;
  canvas.height = ch;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  // Ensure fonts are loaded before drawing
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready.catch(() => {});
  }

  onProgress?.(2, isFr ? 'Chargement des médias…' : 'Loading media…');

  const readyScenes = scenes.filter((s) => s.previewUrl);
  const loadedScenes: LoadedScene[] = [];
  for (let i = 0; i < readyScenes.length; i += 1) {
    if (signal?.aborted) return null;
    const sc = readyScenes[i];
    if (sc.mediaType === 'video' && sc.previewUrl) {
      const video = await loadVideo(sc.previewUrl);
      const rawDur =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : sc.videoDurationSec || 4.5;
      loadedScenes.push({
        scene: sc,
        durationSec: Math.min(6.5, Math.max(2.8, rawDur)),
        video,
        panDir: i % 2 === 0 ? 1 : -1,
      });
    } else if (sc.previewUrl) {
      const img = await loadImage(sc.previewUrl);
      loadedScenes.push({
        scene: sc,
        durationSec: 4.2,
        img,
        panDir: i % 2 === 0 ? 1 : -1,
      });
    }
  }

  if (loadedScenes.length === 0) {
    throw new Error(
      isFr
        ? 'Ajoutez au moins une photo ou vidéo avant de lancer le montage.'
        : 'Add at least one photo or video before generating.'
    );
  }

  const introDur = 3.0;
  const outroDur = 3.2;
  const totalDur =
    introDur + loadedScenes.reduce((acc, s) => acc + s.durationSec, 0) + outroDur;

  const soundtrack = await createSoundtrackTrack(
    config.music,
    totalDur,
    config.customAudioFile,
    !record
  );

  let recorder: MediaRecorder | null = null;
  const chunks: BlobPart[] = [];
  let chosenFormat: { mimeType: string; extension: 'mp4' | 'webm' } = {
    mimeType: 'video/webm',
    extension: 'webm',
  };

  if (record) {
    chosenFormat = pickSupportedMimeType();
    const videoStream = canvas.captureStream(30);
    const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
    if (soundtrack.audioTrack) {
      tracks.push(soundtrack.audioTrack);
    }
    const combined = new MediaStream(tracks);
    recorder = chosenFormat.mimeType
      ? new MediaRecorder(combined, {
          mimeType: chosenFormat.mimeType,
          videoBitsPerSecond: 4_500_000,
        })
      : new MediaRecorder(combined);
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.start(250);
  }

  const stopAllVideos = () => {
    for (const ls of loadedScenes) {
      if (ls.video) {
        try {
          ls.video.pause();
        } catch {
          // ignore
        }
      }
    }
  };

  let activeVideoIdx = -1;
  const startTime = performance.now();

  try {
    await new Promise<void>((resolve) => {
      const tick = () => {
        if (signal?.aborted) {
          stopAllVideos();
          resolve();
          return;
        }
        const elapsed = (performance.now() - startTime) / 1000;
        if (elapsed >= totalDur) {
          stopAllVideos();
          onProgress?.(100, isFr ? 'Finalisation…' : 'Finalizing…');
          resolve();
          return;
        }

        const pct = Math.min(99, Math.max(3, Math.round((elapsed / totalDur) * 100)));

        if (elapsed < introDur) {
          drawIntroFrame(ctx, cw, ch, config, elapsed / introDur);
          onProgress?.(pct, isFr ? 'Carton d’ouverture…' : 'Opening title…');
        } else if (elapsed >= totalDur - outroDur) {
          if (activeVideoIdx !== -1) {
            loadedScenes[activeVideoIdx]?.video?.pause();
            activeVideoIdx = -1;
          }
          const outroElapsed = elapsed - (totalDur - outroDur);
          drawOutroFrame(ctx, cw, ch, config, outroElapsed / outroDur);
          onProgress?.(pct, isFr ? 'Carton de fin…' : 'Closing card…');
        } else {
          let cursor = introDur;
          for (let i = 0; i < loadedScenes.length; i += 1) {
            const ls = loadedScenes[i];
            if (elapsed >= cursor && elapsed < cursor + ls.durationSec) {
              if (ls.video && activeVideoIdx !== i) {
                if (activeVideoIdx !== -1) {
                  loadedScenes[activeVideoIdx]?.video?.pause();
                }
                ls.video.currentTime = 0;
                void ls.video.play().catch(() => {});
                activeVideoIdx = i;
              }
              const sceneProgress = (elapsed - cursor) / ls.durationSec;
              drawSceneFrame(ctx, cw, ch, ls, sceneProgress);
              onProgress?.(
                pct,
                `${isFr ? 'Scène' : 'Scene'} ${i + 1}/${loadedScenes.length} · ${ls.scene.title}`
              );
              break;
            }
            cursor += ls.durationSec;
          }
        }

        window.requestAnimationFrame(tick);
      };

      window.requestAnimationFrame(tick);
    });
  } finally {
    soundtrack.cleanup();
    stopAllVideos();
  }

  if (signal?.aborted) {
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    return null;
  }

  if (!record || !recorder) {
    return null;
  }

  const blob = await new Promise<Blob>((resolve) => {
    recorder!.onstop = () => {
      resolve(new Blob(chunks, { type: chosenFormat.mimeType || 'video/webm' }));
    };
    if (recorder!.state !== 'inactive') {
      recorder!.stop();
    } else {
      resolve(new Blob(chunks, { type: chosenFormat.mimeType || 'video/webm' }));
    }
  });

  return {
    blob,
    mimeType: blob.type || chosenFormat.mimeType || 'video/webm',
    extension: chosenFormat.extension,
  };
}
