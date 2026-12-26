"use client";

import { useEffect, useRef } from "react";
import { GROUND, HEARTS, PUFFS, ROWS, sceneAt } from "./bot-timeline";
import styles from "./trang-chu.module.css";

/** Khung hình đầu, cũng là hình tĩnh cho máy đã tắt hiệu ứng chuyển động */
const FIRST = sceneAt(1.1);

/** Gắn tên chi tiết + trạng thái ban đầu; sau đó useEffect cập nhật trực tiếp, không render lại React */
function part(name: string) {
  return { "data-part": name, ...FIRST[name] };
}

const range = (count: number) => Array.from({ length: count }, (_, i) => i);

const STARS = [
  [70, 176, 1.6], [180, 120, 1.2], [265, 88, 2], [350, 150, 1.3], [440, 74, 1.7], [540, 90, 1.3],
  [610, 128, 1.8], [930, 96, 1.2], [790, 200, 1.4], [850, 104, 1.9], [1120, 88, 1.3], [1170, 110, 1.7],
];

export default function BotScene() {
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const parts = new Map<string, Element>();
    svg.querySelectorAll("[data-part]").forEach((el) => parts.set(el.getAttribute("data-part")!, el));
    const applied = new Map<string, string>();

    const draw = (seconds: number) => {
      for (const [name, attrs] of Object.entries(sceneAt(seconds))) {
        const el = parts.get(name);
        if (!el) continue;
        for (const [attr, value] of Object.entries(attrs)) {
          const id = `${name}.${attr}`;
          if (value === undefined || applied.get(id) === value) continue;
          applied.set(id, value);
          if (attr === "text") el.textContent = value;
          else el.setAttribute(attr, value);
        }
      }
    };

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = 0;
    let seconds = 0;
    let visible = true;

    const tick = (now: number) => {
      // Khựng lâu (đổi tab…) thì chạy tiếp từ chỗ cũ, không nhảy cóc
      seconds += Math.min(0.1, Math.max(0, now - last) / 1000);
      last = now;
      draw(seconds);
      frame = requestAnimationFrame(tick);
    };
    const update = () => {
      cancelAnimationFrame(frame);
      if (reduced.matches) draw(1.1);
      else if (visible) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(svg);
    reduced.addEventListener("change", update);
    update();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      reduced.removeEventListener("change", update);
    };
  }, []);

  return (
    <div
      className={styles.stage}
      role="img"
      aria-label="Chú bot nhận thư từ máy, chạy đến màn hình MS Teams để giao tin rồi chạy về"
    >
      {/* Cảnh nền đứng yên, tách riêng để trình duyệt không phải vẽ lại */}
      <svg className={styles.layer} viewBox="0 60 1200 484" aria-hidden="true">
        <defs>
          <linearGradient id="bsSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#18233f" />
            <stop offset="0.45" stopColor="#34507f" />
            <stop offset="0.72" stopColor="#8a86ad" />
            <stop offset="0.86" stopColor="#f0ae8e" />
          </linearGradient>
        </defs>
        <rect width="1200" height="560" fill="url(#bsSky)" />
        <circle cx="700" cy="140" r="34" fill="#fff0cf" />
        <circle cx="688" cy="132" r="7" fill="#f3dcae" />
        <circle cx="711" cy="152" r="5" fill="#f3dcae" />
        <path d="M0 372Q150 292 330 348T700 330T1010 336T1200 306V470H0Z" fill="#5d6390" />
        {/* Nhà máy */}
        <g fill="#414a76">
          <path d="M392 440V318L450 282V318L508 282V318L566 282V318L624 282V440Z" />
          <rect x="640" y="250" width="24" height="190" rx="4" />
          <rect x="624" y="352" width="104" height="88" />
        </g>
        <g fill="#ffd27a">
          {[412, 452, 492, 532, 572].map((x) => (
            <rect key={x} x={x} y="346" width="22" height="26" rx="4" opacity={x === 492 ? 0.45 : 0.95} />
          ))}
          <rect x="676" y="374" width="34" height="18" rx="4" />
        </g>
        <rect x="640" y="262" width="24" height="9" fill="#f2637e" />
        <path d="M0 418Q200 376 420 412T860 404T1200 396V480H0Z" fill="#35406a" />
        {/* Cây */}
        {[262, 758, 836].map((x, i) => (
          <g key={x} transform={`translate(${x} 430) scale(${i === 1 ? 0.8 : 1})`}>
            <rect x="-4" y="-30" width="8" height="40" rx="3" fill="#2a3156" />
            <circle cy="-48" r="25" fill="#3f7d7b" />
            <circle cx="-8" cy="-56" r="11" fill="#559a93" />
          </g>
        ))}
        {/* Đường */}
        <rect y="430" width="1200" height="130" fill="#26304f" />
        <rect y="430" width="1200" height="7" fill="#4b5887" />
        <g fill="#4b5887">
          {range(9).map((i) => (
            <rect key={i} x={34 + i * 136} y="502" width="66" height="8" rx="4" />
          ))}
        </g>
      </svg>

      <svg ref={ref} className={styles.layer} viewBox="0 60 1200 484" aria-hidden="true">
        <defs>
          <clipPath id="bsScreen">
            <rect x="-126" y="-250" width="252" height="186" rx="8" />
          </clipPath>
          <radialGradient id="bsGlow">
            <stop offset="0" stopColor="#a9acff" stopOpacity="0.9" />
            <stop offset="1" stopColor="#a9acff" stopOpacity="0" />
          </radialGradient>
        </defs>

        {range(3).map((group) => (
          <g key={group} {...part(`stars${group}`)} fill="#fff">
            {STARS.filter((_, i) => i % 3 === group).map(([x, y, r]) => (
              <circle key={x} cx={x} cy={y} r={r} />
            ))}
          </g>
        ))}
        {["cloudA", "cloudB"].map((name) => (
          <g key={name} {...part(name)}>
            <path
              d="M-58 18a19 19 0 0 1 6-37a30 30 0 0 1 56-9a24 24 0 0 1 42 12a17 17 0 0 1 8 34Z"
              fill="#c4cdea"
              opacity="0.42"
            />
          </g>
        ))}

        {/* Máy CNC gửi thư */}
        <g {...part("machine")}>
          <ellipse cy="3" rx="96" ry="9" fill="#10162a" opacity="0.35" />
          <rect x="-46" y="-196" width="8" height="26" fill="#8e9abb" />
          <rect x="-51" y="-216" width="18" height="24" rx="6" fill="#ffb83d" {...part("beacon")} />
          <rect x="-84" y="-174" width="168" height="174" rx="16" fill="#e9edf7" />
          <path d="M-84 -46H84V-16A16 16 0 0 1 68 0H-68A16 16 0 0 1 -84 -16Z" fill="#3c9a90" />
          <rect x="-68" y="-156" width="88" height="94" rx="10" fill="#1f2a49" />
          <g {...part("spindle")}>
            <rect x="-34" y="-156" width="20" height="34" rx="3" fill="#aab6d4" />
            <path d="M-29 -122H-19L-24 -108Z" fill="#ffd27a" />
          </g>
          <rect x="-52" y="-82" width="56" height="12" rx="3" fill="#6f7ea8" />
          <rect x="32" y="-156" width="40" height="30" rx="6" fill="#1f2a49" />
          <path d="M38 -136l8 -7l7 5l12 -12" fill="none" stroke="#7ef0e0" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="40" cy="-113" r="5" fill="#f2637e" />
          <circle cx="54" cy="-113" r="5" fill="#ffd27a" />
          <circle cx="68" cy="-113" r="5" fill="#3fc6a4" />
          <rect x="34" y="-100" width="50" height="14" rx="5" fill="#1f2a49" />
          <text y="-18" textAnchor="middle" fontSize="17" fontWeight="700" fill="#fff">
            MÁY 1
          </text>
        </g>

        {/* Màn hình MS Teams */}
        <g {...part("monitor")}>
          <ellipse {...part("glow")} cy="-180" rx="230" ry="215" fill="url(#bsGlow)" />
          <ellipse cy="3" rx="82" ry="8" fill="#10162a" opacity="0.35" />
          <path d="M-13 -50H13L17 -8H-17Z" fill="#8e9abb" />
          <rect x="-56" y="-11" width="112" height="13" rx="6.5" fill="#b9c3dd" />
          <rect x="-138" y="-306" width="276" height="260" rx="18" fill="#f5f6fc" />
          <path d="M-138 -262V-288A18 18 0 0 1 -120 -306H120A18 18 0 0 1 138 -288V-262Z" fill="#5b5fc7" />
          <path d="M-122 -294h24a5 5 0 0 1 5 5v10a5 5 0 0 1 -5 5h-13l-7 6v-6h-4a5 5 0 0 1 -5 -5v-10a5 5 0 0 1 5 -5Z" fill="#fff" />
          <text x="-82" y="-278" fontSize="18" fontWeight="700" fill="#fff">
            MS Teams
          </text>
          <g clipPath="url(#bsScreen)">
            {range(ROWS).map((i) => (
              <g key={i} {...part(`row${i}`)}>
                <rect x="-126" y="-248" width="252" height="54" rx="10" fill="#e6e8f6" />
                <rect x="-126" y="-240" width="5" height="38" rx="2.5" {...part(`rowColor${i}`)} />
                <rect x="-111" y="-236" width="32" height="28" rx="10" fill="#1c2645" />
                <circle cx="-101" cy="-223" r="3.4" fill="#7ef0e0" />
                <circle cx="-89" cy="-223" r="3.4" fill="#7ef0e0" />
                <text x="-68" y="-226" fontSize="14" fontWeight="700" fill="#4a4eb3">
                  Bot Automate
                </text>
                <text x="-68" y="-207" fontSize="15" fill="#2a3050" data-part={`rowText${i}`}>
                  {FIRST[`rowText${i}`].text}
                </text>
              </g>
            ))}
          </g>
        </g>

        {range(PUFFS).map((i) => (
          <g key={i} {...part(`puff${i}`)} fill="#c4cdea">
            <circle r="10" />
            <circle cx="11" cy="3" r="7" />
            <circle cx="-10" cy="4" r="6" />
          </g>
        ))}

        {/* Bot */}
        <ellipse {...part("shadow")} rx="54" ry="8" fill="#0b1020" />
        <g {...part("bot")} strokeLinecap="round">
          <path {...part("scarf")} fill="none" stroke="#e86f34" strokeWidth="14" />
          <path {...part("armFar")} fill="none" stroke="#a9b5d3" strokeWidth="11" />
          <circle {...part("handFar")} r="9" fill="#c3cce3" />
          <path {...part("legFar")} fill="none" stroke="#a9b5d3" strokeWidth="12" />
          <rect {...part("footFar")} x="-14" y="-5" width="28" height="14" rx="7" fill="#d9682f" />
          <path {...part("legNear")} fill="none" stroke="#cfd7ea" strokeWidth="12" />
          <rect {...part("footNear")} x="-14" y="-5" width="28" height="14" rx="7" fill="#ff8a4c" />
          <g {...part("body")}>
            <rect x="-34" y="-58" width="68" height="62" rx="24" fill="#f6f8fd" />
            <path d="M-33 -14Q0 2 33 -14Q30 4 10 4H-10Q-30 4 -33 -14Z" fill="#d5dcee" />
            <path {...part("strap")} fill="none" stroke="#9a5c33" strokeWidth="5" />
            <g {...part("bag")}>
              <rect x="-17" y="-10" width="34" height="27" rx="7" fill="#b9733f" />
              <path d="M-17 -3A7 7 0 0 1 -10 -10H10A7 7 0 0 1 17 -3V1Q0 12 -17 1Z" fill="#d48b51" />
              <circle cy="5" r="3" fill="#ffd27a" />
            </g>
            <rect x="-31" y="-62" width="62" height="16" rx="8" fill="#ff8a4c" />
            <g {...part("head")}>
              <g {...part("antenna")}>
                <path d="M0 4V-16" stroke="#a9b5d3" strokeWidth="5" />
                {/* Chuông giống logo */}
                <path d="M-14 -17Q-9 -20 -9 -29A9 9 0 0 1 9 -29Q9 -20 14 -17Z" fill="#ffc83d" stroke="#ffc83d" strokeWidth="3" strokeLinejoin="round" />
                <circle cy="-13" r="4" fill="#e39a1b" />
                <path d="M-4 -31Q-4 -35 0 -35" fill="none" stroke="#fff3c9" strokeWidth="2.5" />
              </g>
              <rect x="-68" y="-15" width="18" height="32" rx="9" fill="#ff8a4c" />
              <rect x="50" y="-15" width="18" height="32" rx="9" fill="#ff8a4c" />
              <rect x="-60" y="-42" width="120" height="86" rx="36" fill="#f6f8fd" />
              <path d="M-58 14Q-50 36 0 36T58 14Q54 44 24 44H-24Q-54 44 -58 14Z" fill="#d5dcee" />
              <path d="M-38 -28Q-30 -36 -16 -36" fill="none" stroke="#fff" strokeWidth="5" />
              <g {...part("face")}>
                <rect x="-46" y="-28" width="92" height="60" rx="26" fill="#1c2645" />
                <g {...part("cheeks")} fill="#ff8fa8" opacity="0.85">
                  <ellipse cx="-31" rx="7" ry="4.5" />
                  <ellipse cx="31" rx="7" ry="4.5" />
                </g>
                <g {...part("eyes")}>
                  <ellipse cx="-18" rx="8" ry="10.5" fill="#7ef0e0" />
                  <ellipse cx="18" rx="8" ry="10.5" fill="#7ef0e0" />
                  <circle cx="-15" cy="-4" r="3" fill="#fff" />
                  <circle cx="21" cy="-4" r="3" fill="#fff" />
                </g>
                <g {...part("eyesHappy")} fill="none" stroke="#7ef0e0" strokeWidth="5">
                  <path d="M-27 4Q-18 -11 -9 4" />
                  <path d="M9 4Q18 -11 27 4" />
                </g>
                <path {...part("mouth")} d="M-7 -1Q0 7 7 -1" fill="none" stroke="#7ef0e0" strokeWidth="3.5" />
                <path {...part("mouthHappy")} d="M-9 -2H9Q8 11 0 11T-9 -2Z" fill="#ff8fa8" stroke="#ff8fa8" strokeWidth="2" strokeLinejoin="round" />
              </g>
            </g>
          </g>
        </g>

        {/* Thư nằm giữa thân và tay trước */}
        <g {...part("letter")}>
          <rect x="-29" y="-20" width="58" height="40" rx="6" fill="#fffaf0" />
          <path d="M-26 17L-6 0M26 17L6 0" stroke="#d9cdb8" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M-27 -16L0 5L27 -16" fill="none" stroke="#d9cdb8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cy="3" r="7.5" {...part("letterSeal")} />
        </g>
        <g {...part("botFront")} strokeLinecap="round">
          <path {...part("armNear")} fill="none" stroke="#cfd7ea" strokeWidth="11" />
          <circle {...part("handNear")} r="9.5" fill="#f6f8fd" />
        </g>

        {range(HEARTS).map((i) => (
          <path
            key={i}
            {...part(`heart${i}`)}
            d="M0 11C-19 -1 -11 -14 0 -5C11 -14 19 -1 0 11Z"
            fill={i % 2 ? "#ffb0c0" : "#ff7f9c"}
          />
        ))}
      </svg>
    </div>
  );
}
