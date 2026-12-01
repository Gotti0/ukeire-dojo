import { useState } from "react";

// 효과음은 파일 없이 Web Audio로 합성한다. 저장소에 오디오 자산과 라이선스 부담을 들이지 않기 위해서다.
const MUTE_KEY = "ukeire_sound_muted";
let ctx = null;
let noise = null;

export function isMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setMuted(muted) {
  try {
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // 저장소를 막은 브라우저에서는 이번 방문 동안만 설정이 유지되지 않을 뿐이다.
  }
}

function audioContext() {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  ctx ??= new AudioCtor();
  // 자동 재생 정책 때문에 사용자 입력 전에는 suspended다. 실패해도 소리만 빠지므로 무시한다.
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

function noiseBuffer(ac) {
  if (noise) return noise;
  const length = Math.floor(ac.sampleRate * 0.06);
  noise = ac.createBuffer(1, length, ac.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  return noise;
}

/** 패가 탁자에 닿는 소리. 딸깍하는 고음 잡음과 둔탁한 저음을 겹친다. 리치 선언패는 더 크고 묵직하게 낸다. */
export function playDiscard({ riichi = false, delay = 0 } = {}) {
  if (isMuted()) return;
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime + delay;
  const out = ac.createGain();
  out.gain.value = riichi ? 0.9 : 0.55;
  out.connect(ac.destination);

  const click = ac.createBufferSource();
  click.buffer = noiseBuffer(ac);
  const band = ac.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = riichi ? 1800 : 2600;
  band.Q.value = 1.2;
  click.connect(band).connect(out);
  click.start(t);

  const knock = ac.createOscillator();
  knock.type = "triangle";
  knock.frequency.setValueAtTime(riichi ? 200 : 260, t);
  knock.frequency.exponentialRampToValueAtTime(riichi ? 90 : 140, t + 0.08);
  const knockGain = ac.createGain();
  knockGain.gain.setValueAtTime(riichi ? 0.8 : 0.5, t);
  knockGain.gain.exponentialRampToValueAtTime(0.001, t + (riichi ? 0.16 : 0.09));
  knock.connect(knockGain).connect(out);
  knock.start(t);
  knock.stop(t + 0.2);
}

/**
 * 하천에서 새로 추가된 패가 시작하는 위치. 처음 그릴 때와 하천이 줄어들 때(새 국)는 새 패가 없다고 본다.
 * 재접속이나 첫 화면에서 하천 전체가 한꺼번에 튀어나오지 않게 하려는 것이다.
 */
export function useFreshFrom(length) {
  const [prev, setPrev] = useState(length);
  const [freshFrom, setFreshFrom] = useState(length);
  if (length !== prev) {
    setPrev(length);
    setFreshFrom(length > prev ? prev : length);
  }
  return freshFrom;
}
