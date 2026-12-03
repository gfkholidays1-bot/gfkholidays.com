import React from 'react';
import {
  GlobalSettings,
  HeadingAnimationItemConfig,
  HeadingMotionStyle,
  HeadingPoseId
} from '../types';
import {
  HEADING_COLOR_THEMES,
  getMergedHeadingAnimations
} from '../lib/serviceModules';

interface HeadingLivingCharacterProps {
  sectionId: string;
  title: string;
  settings?: Partial<GlobalSettings> | null;
  className?: string;
  titleClassName?: string;
  overrideItemConfig?: HeadingAnimationItemConfig;
}

function getMotionWrapperClass(
  motionStyle: HeadingMotionStyle | undefined,
  animate: boolean
): string {
  if (!animate || motionStyle === 'static') return '';
  if (!motionStyle || motionStyle === 'auto') return '';
  switch (motionStyle) {
    case 'bounce':
      return 'gfk-motion-bounce';
    case 'float':
      return 'gfk-motion-float';
    case 'pulse':
      return 'gfk-motion-pulse';
    case 'slide':
      return 'gfk-motion-slide';
    case 'swing':
      return 'gfk-motion-swing';
    default:
      return '';
  }
}

function buildColorSweepGradient(itemCfg: HeadingAnimationItemConfig): string {
  if (itemCfg.colorTheme === 'custom') {
    const from = itemCfg.customColorFrom || '#0D1B3E';
    const to = itemCfg.customColorTo || '#0066FF';
    return `linear-gradient(90deg, ${from} 0%, ${to} 50%, ${from} 100%)`;
  }
  const theme =
    HEADING_COLOR_THEMES.find((t) => t.id === itemCfg.colorTheme) ||
    HEADING_COLOR_THEMES[0];
  return `linear-gradient(90deg, ${theme.from} 0%, ${theme.mid} 45%, ${theme.to} 70%, ${theme.from} 100%)`;
}

function renderSilhouetteSvg(
  pose: HeadingPoseId,
  bubbleText: string | undefined,
  animate: boolean,
  motionStyle?: HeadingMotionStyle
) {
  if (pose === 'none' || pose === 'fire_glow' || pose === 'color_wave') return null;

  const isAuto = !motionStyle || motionStyle === 'auto';
  const effectiveAnimate = animate && motionStyle !== 'static';
  const customMotionClass = getMotionWrapperClass(motionStyle, animate);

  const bobClass = effectiveAnimate && isAuto ? 'gfk-anim-bob' : '';
  const waveClass = effectiveAnimate ? 'gfk-anim-wave' : '';
  const driveClass = effectiveAnimate && isAuto ? 'gfk-anim-drive' : '';
  const sprintClass = effectiveAnimate && isAuto ? 'gfk-anim-sprint' : '';
  const floatZClass = effectiveAnimate ? 'gfk-anim-float-z' : '';
  const seasonClass = effectiveAnimate ? 'gfk-anim-season' : '';
  const climbClass = effectiveAnimate && isAuto ? 'gfk-anim-takeoff' : '';

  let graphic: React.ReactNode = null;

  switch (pose) {
    case 'tickets_hi':
      graphic = (
        <svg
          width="30"
          height="32"
          viewBox="0 0 36 38"
          fill="none"
          className="text-zinc-950 shrink-0"
          aria-hidden="true"
        >
          <circle cx="15" cy="8.5" r="4.2" fill="currentColor" />
          <path
            d="M9.5 19.5c0-3.3 2.4-5.5 5.5-5.5s5.5 2.2 5.5 5.5v7.5h-2.5v8.5h-2.2v-7.5h-1.6v7.5H12v-8.5H9.5v-7.5z"
            fill="currentColor"
          />
          <g className={waveClass}>
            <path d="M19.5 16.5l7.2-5.5 1.8 2.1-7.4 6z" fill="currentColor" />
            <rect
              x="24.5"
              y="4"
              width="6.5"
              height="9.5"
              rx="1.2"
              transform="rotate(14 24.5 4)"
              fill="currentColor"
            />
            <rect
              x="27.2"
              y="6.2"
              width="6.2"
              height="9.2"
              rx="1.2"
              transform="rotate(28 27.2 6.2)"
              fill="#18181B"
              stroke="#FFFFFF"
              strokeWidth="0.9"
            />
          </g>
        </svg>
      );
      break;

    case 'tickets_jumping':
      graphic = (
        <svg
          width="32"
          height="32"
          viewBox="0 0 38 38"
          fill="none"
          className={`text-zinc-950 shrink-0 ${effectiveAnimate && isAuto ? 'gfk-motion-bounce' : ''}`}
          aria-hidden="true"
        >
          <circle cx="19" cy="8" r="4" fill="currentColor" />
          <path
            d="M19 13.5l-7-5.5-1.7 2 6.5 5.8v9l-4.2 7.5h2.7l3.7-6.2 3.7 6.2h2.7l-4.2-7.5v-9l6.5-5.8-1.7-2-7 5.5z"
            fill="currentColor"
          />
          <rect
            x="6"
            y="4"
            width="6.5"
            height="9"
            rx="1.2"
            transform="rotate(-18 6 4)"
            fill="currentColor"
          />
          <rect
            x="25.5"
            y="2.5"
            width="6.5"
            height="9"
            rx="1.2"
            transform="rotate(18 25.5 2.5)"
            fill="currentColor"
          />
        </svg>
      );
      break;

    case 'hotel_checkin':
      graphic = (
        <svg
          width="34"
          height="32"
          viewBox="0 0 40 36"
          fill="none"
          className={`text-zinc-950 shrink-0 ${bobClass}`}
          aria-hidden="true"
        >
          <path d="M27 7h9v26h-9V7zm2.4 4.5v4h4.2v-4h-4.2z" fill="currentColor" opacity="0.22" />
          <circle cx="13.5" cy="8.5" r="3.9" fill="currentColor" />
          <path
            d="M9.5 18.5c0-2.8 1.9-4.7 4.2-4.7s4.2 1.9 4.2 4.7V26h-1.8v7h-2.1v-6.2h-0.8V33h-2.1v-7H9.5v-7.5z"
            fill="currentColor"
          />
          <path d="M17.2 20.5l4.2 4.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <rect x="20.5" y="21.5" width="7.2" height="10" rx="1.6" fill="currentColor" />
          <circle cx="22.1" cy="32.6" r="1.3" fill="currentColor" />
          <circle cx="26.2" cy="32.6" r="1.3" fill="currentColor" />
        </svg>
      );
      break;

    case 'hotel_sleeping':
      graphic = (
        <svg
          width="36"
          height="30"
          viewBox="0 0 42 34"
          fill="none"
          className="text-zinc-950 shrink-0"
          aria-hidden="true"
        >
          <rect x="4" y="13" width="3" height="17" rx="1.2" fill="currentColor" />
          <rect x="4" y="22" width="32" height="5" rx="1.5" fill="currentColor" />
          <rect x="33" y="19" width="3" height="11" rx="1.2" fill="currentColor" />
          <circle cx="11.5" cy="17.2" r="3.1" fill="currentColor" />
          <path d="M15.2 18.8c4.5-2.6 14.2-2.2 17.5 1.8v2.2H14.2l1-4z" fill="currentColor" />
          <g className={floatZClass}>
            <text x="23" y="12" fill="currentColor" fontSize="8" fontWeight="900">
              z
            </text>
            <text x="29" y="8" fill="currentColor" fontSize="6.5" fontWeight="800" opacity="0.75">
              z
            </text>
          </g>
        </svg>
      );
      break;

    case 'hotel_bellhop':
      graphic = (
        <svg
          width="36"
          height="32"
          viewBox="0 0 42 36"
          fill="none"
          className={`text-zinc-950 shrink-0 ${driveClass}`}
          aria-hidden="true"
        >
          <path d="M8 25h22v3.5H8V25z" fill="currentColor" />
          <path
            d="M11 25V12c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5v13"
            stroke="currentColor"
            strokeWidth="2.1"
            fill="none"
          />
          <circle cx="19" cy="5.5" r="1.8" fill="currentColor" />
          <rect x="13" y="15.5" width="7" height="9.5" rx="1.2" fill="currentColor" />
          <rect x="21" y="18" width="5.5" height="7" rx="1.2" fill="currentColor" opacity="0.82" />
          <circle cx="11.5" cy="30.8" r="2" fill="currentColor" />
          <circle cx="26.5" cy="30.8" r="2" fill="currentColor" />
        </svg>
      );
      break;

    case 'transfer_car':
      graphic = (
        <svg
          width="38"
          height="28"
          viewBox="0 0 44 30"
          fill="none"
          className="text-zinc-950 shrink-0"
          aria-hidden="true"
        >
          <line
            x1="2"
            y1="25.5"
            x2="42"
            y2="25.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray="4 3"
            opacity="0.45"
          />
          <line x1="2" y1="13" x2="8" y2="13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
          <line x1="1" y1="17" x2="6" y2="17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.4" />
          <g className={driveClass}>
            <path
              d="M11 16.5l3.6-5.8c.7-1.1 1.9-1.7 3.2-1.7h9.8c1.5 0 2.9.8 3.6 2.1l2.8 5.4h2.5c1.4 0 2.5 1.1 2.5 2.5v2.8c0 .8-.7 1.5-1.5 1.5h-2c-.4-1.8-2-3.1-3.9-3.1s-3.5 1.3-3.9 3.1H18.4c-.4-1.8-2-3.1-3.9-3.1s-3.5 1.3-3.9 3.1H9.5c-.8 0-1.5-.7-1.5-1.5v-2.7c0-1.5 1.3-2.6 3-2.6z"
              fill="currentColor"
            />
            <path d="M16.2 11.2h9.5l2 3.8H14l2.2-3.8z" fill="#FFFFFF" opacity="0.88" />
            <circle cx="14.5" cy="23.2" r="2.7" fill="currentColor" />
            <circle cx="31.6" cy="23.2" r="2.7" fill="currentColor" />
          </g>
        </svg>
      );
      break;

    case 'transfer_van':
      graphic = (
        <svg
          width="38"
          height="28"
          viewBox="0 0 44 30"
          fill="none"
          className="text-zinc-950 shrink-0"
          aria-hidden="true"
        >
          <line
            x1="2"
            y1="26"
            x2="42"
            y2="26"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="4 3"
            opacity="0.4"
          />
          <g className={driveClass}>
            <path
              d="M6 10c0-1.6 1.3-3 3-3h18.5c2 0 3.8 1 4.8 2.8L36 16h2c1.4 0 2.5 1.1 2.5 2.5v3.2c0 .9-.7 1.6-1.6 1.6h-1.8a3.8 3.8 0 0 0-7.4 0H16.5a3.8 3.8 0 0 0-7.4 0H7.5c-.8 0-1.5-.7-1.5-1.5V10z"
              fill="currentColor"
            />
            <rect x="9.5" y="9.8" width="5.5" height="4.5" rx="0.8" fill="#FFFFFF" opacity="0.88" />
            <rect x="17" y="9.8" width="5.5" height="4.5" rx="0.8" fill="#FFFFFF" opacity="0.88" />
            <path d="M24.5 9.8h4.2l3 4.5h-7.2V9.8z" fill="#FFFFFF" opacity="0.88" />
            <circle cx="12.8" cy="23.2" r="2.6" fill="currentColor" />
            <circle cx="33.4" cy="23.2" r="2.6" fill="currentColor" />
          </g>
        </svg>
      );
      break;

    case 'transfer_running':
      graphic = (
        <svg
          width="34"
          height="30"
          viewBox="0 0 38 34"
          fill="none"
          className={`text-zinc-950 shrink-0 ${sprintClass}`}
          aria-hidden="true"
        >
          <line x1="2" y1="11" x2="8" y2="11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.5" />
          <line x1="1" y1="16" x2="6" y2="16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.35" />
          <circle cx="21" cy="7.5" r="3.6" fill="currentColor" />
          <path
            d="M19.5 12.2l4.8 4.4 4.2-.8-.4 2.3-5.2.9-3.2-2.6-2 4.6 5.2 4.5-2.5 5.2-2.2-1.1 1.7-3.6-4.7-3.9-4.5 5.8-2-1.5 5.3-7 2.2-5.4-4-1.7-2.6 2.8-1.7-1.6 3.7-4 6.3 1.7z"
            fill="currentColor"
          />
          <rect x="26.5" y="17.5" width="6.2" height="4.8" rx="1" fill="currentColor" />
        </svg>
      );
      break;

    case 'seasonal_cycle':
      graphic = (
        <svg
          width="34"
          height="32"
          viewBox="0 0 36 34"
          fill="none"
          className="text-zinc-950 shrink-0"
          aria-hidden="true"
        >
          <g className={seasonClass} opacity="0.72">
            <circle cx="18" cy="3.2" r="2.1" fill="currentColor" />
            <path d="M31.5 17l-2.4-1.3v2.6l2.4-1.3z" fill="currentColor" />
            <circle cx="18" cy="30.8" r="1.8" fill="currentColor" />
            <path d="M4.5 17l2.4 1.3v-2.6L4.5 17z" fill="currentColor" />
          </g>
          <g className={bobClass}>
            <path d="M11 14.5c0-3.6 3.1-6.2 7-6.2s7 2.6 7 6.2H11z" fill="currentColor" />
            <circle cx="18" cy="18.2" r="2.7" fill="currentColor" />
            <path d="M14.5 23.2c0-1.9 1.6-3 3.5-3s3.5 1.1 3.5 3V29h-7v-5.8z" fill="currentColor" />
          </g>
        </svg>
      );
      break;

    case 'seasonal_palm':
      graphic = (
        <svg
          width="34"
          height="32"
          viewBox="0 0 38 36"
          fill="none"
          className={`text-zinc-950 shrink-0 ${effectiveAnimate && isAuto ? 'gfk-motion-swing' : ''}`}
          aria-hidden="true"
        >
          <circle cx="28.5" cy="8.5" r="3.6" fill="currentColor" opacity="0.75" />
          <path d="M14.5 31c1-6 2.5-11 5.5-16" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M20 15c-4-4-9.5-3.5-12 0 4-.5 7.5.5 10.5 2.5z" fill="currentColor" />
          <path d="M20 15c3.5-4.5 9-4 11.5-.5-3.8-.3-7 .6-10 2.5z" fill="currentColor" />
          <path d="M20 15c-1.5-5.5 1.5-9.5 5-10.5-1.8 3-2.5 6-2 9.5z" fill="currentColor" />
          <path d="M7 31.5c5-2.5 13-2.5 19 0H7z" fill="currentColor" opacity="0.85" />
        </svg>
      );
      break;

    case 'flight_boarding':
      graphic = (
        <svg
          width="38"
          height="32"
          viewBox="0 0 42 34"
          fill="none"
          className="text-zinc-950 shrink-0"
          aria-hidden="true"
        >
          <circle cx="9.5" cy="16" r="3" fill="currentColor" />
          <path d="M6.8 22.8c0-2 1.2-3.4 2.7-3.4s2.7 1.4 2.7 3.4V30H6.8v-7.2z" fill="currentColor" />
          <g className={climbClass}>
            <path
              d="M16 18.2l6.2-1.8 4.4-7.4 2.4-.7-1.6 7.1 6-1.8 1.6-2.8 1.8-.5-.7 3.7 2.3 1.4-1.7.6-2.4-.7-5.6 2.1 1.6 5.2-2.2.7-3.6-4.7-6.1 1.9-2.4-2.6z"
              fill="currentColor"
            />
          </g>
        </svg>
      );
      break;

    case 'flight_soaring':
      graphic = (
        <svg
          width="36"
          height="28"
          viewBox="0 0 38 30"
          fill="none"
          className={`text-zinc-950 shrink-0 ${effectiveAnimate && isAuto ? 'gfk-motion-float' : ''}`}
          aria-hidden="true"
        >
          <line x1="2" y1="12" x2="10" y2="12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.45" />
          <line x1="4" y1="18" x2="11" y2="18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.35" />
          <path
            d="M34 14.5c0 1.1-.9 1.9-2.2 1.9h-7.2l-5 8.2H17l2.5-8.2h-5.3l-2.5 3H10l1.2-4.9L10 9.6h1.7l2.5 3h5.3L17 4.4h2.6l5 8.2h7.2c1.3 0 2.2.8 2.2 1.9z"
            fill="currentColor"
          />
        </svg>
      );
      break;

    case 'visa_thankyou':
      graphic = (
        <svg
          width="32"
          height="32"
          viewBox="0 0 36 36"
          fill="none"
          className={`text-zinc-950 shrink-0 ${bobClass}`}
          aria-hidden="true"
        >
          <circle cx="13" cy="9" r="4" fill="currentColor" />
          <path
            d="M8.2 19.5c0-3 2.1-5.1 4.8-5.1s4.8 2.1 4.8 5.1V32h-2.5v-5.5h-4.6V32H8.2V19.5z"
            fill="currentColor"
          />
          <rect x="19.5" y="12" width="11" height="14" rx="1.8" fill="currentColor" />
          <circle cx="25" cy="18" r="2.7" stroke="#FFFFFF" strokeWidth="1.4" />
          <path d="M23.7 18l.9.9 1.9-1.9" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
      break;

    case 'visa_stamp':
      graphic = (
        <svg
          width="32"
          height="32"
          viewBox="0 0 36 36"
          fill="none"
          className={`text-zinc-950 shrink-0 ${effectiveAnimate && isAuto ? 'gfk-motion-pulse' : ''}`}
          aria-hidden="true"
        >
          <rect x="6" y="7" width="18" height="24" rx="2.5" fill="currentColor" />
          <circle cx="15" cy="17" r="4.5" stroke="#FFFFFF" strokeWidth="1.4" />
          <path d="M12.5 17l1.8 1.8 3.2-3.4" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M23 5h6v3c0 1.4-1.5 2.5-1.5 4.2h-3c0-1.7-1.5-2.8-1.5-4.2V5z" fill="currentColor" opacity="0.85" />
          <rect x="21" y="12.5" width="10" height="2.4" rx="1" fill="currentColor" />
        </svg>
      );
      break;

    case 'dining_cruise':
      graphic = (
        <svg
          width="34"
          height="30"
          viewBox="0 0 38 32"
          fill="none"
          className={`text-zinc-950 shrink-0 ${bobClass}`}
          aria-hidden="true"
        >
          <path d="M18 5v15h9.5L18 5z" fill="currentColor" />
          <path d="M16.2 8.5L10.5 20h5.7V8.5z" fill="currentColor" opacity="0.65" />
          <path d="M7 21.5h24l-2.8 4.8H9.8L7 21.5z" fill="currentColor" />
          <path
            d="M5 28.5c2.2-1.2 4.4-1.2 6.6 0s4.4 1.2 6.6 0 4.4-1.2 6.6 0 4.4 1.2 6.6 0"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.45"
          />
        </svg>
      );
      break;

    case 'dining_cloche':
      graphic = (
        <svg
          width="34"
          height="30"
          viewBox="0 0 38 32"
          fill="none"
          className={`text-zinc-950 shrink-0 ${bobClass}`}
          aria-hidden="true"
        >
          <circle cx="19" cy="7.5" r="2.2" fill="currentColor" />
          <path d="M7 21c0-6.8 5.4-11.5 12-11.5S31 14.2 31 21H7z" fill="currentColor" />
          <rect x="4" y="23" width="30" height="3.2" rx="1.6" fill="currentColor" />
        </svg>
      );
      break;

    case 'explorer_camera':
      graphic = (
        <svg
          width="32"
          height="32"
          viewBox="0 0 36 36"
          fill="none"
          className={`text-zinc-950 shrink-0 ${bobClass}`}
          aria-hidden="true"
        >
          <circle cx="15" cy="9" r="3.8" fill="currentColor" />
          <path d="M9.5 19.5c0-3 2.4-5.2 5.5-5.2s5.5 2.2 5.5 5.2v12h-2.5v-6h-6v6H9.5v-12z" fill="currentColor" />
          <rect x="19" y="13" width="11" height="8" rx="1.8" fill="currentColor" />
          <circle cx="24.5" cy="17" r="2.2" fill="#FFFFFF" />
          <path d="M29 9l2.5-2.5M32 13h3M31 19l2.2 1.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.65" />
        </svg>
      );
      break;

    case 'explorer_map':
    default:
      graphic = (
        <svg
          width="30"
          height="30"
          viewBox="0 0 34 34"
          fill="none"
          className={`text-zinc-950 shrink-0 ${bobClass}`}
          aria-hidden="true"
        >
          <rect x="6.5" y="14" width="5.5" height="9" rx="2" fill="currentColor" opacity="0.82" />
          <circle cx="17" cy="8.5" r="3.8" fill="currentColor" />
          <path
            d="M12.5 18c0-2.8 2-4.7 4.5-4.7s4.5 1.9 4.5 4.7v6.2l2.2 6.6h-2.5l-1.9-5.4H15l-1.8 5.4h-2.5l1.8-6.6V18z"
            fill="currentColor"
          />
          <path d="M22.5 14.5l5.5-2v7.2l-5.5 2v-7.2z" fill="currentColor" opacity="0.9" />
        </svg>
      );
      break;
  }

  return (
    <span className={`inline-flex items-center gap-1.5 shrink-0 select-none ${customMotionClass}`}>
      {graphic}
      {bubbleText && (
        <span className="px-1.5 py-0.5 rounded-md bg-zinc-950 text-white text-[9.5px] font-extrabold leading-none tracking-tight shadow-2xs whitespace-nowrap">
          {bubbleText}
        </span>
      )}
    </span>
  );
}

export default function HeadingLivingCharacter({
  sectionId,
  title,
  settings,
  className = '',
  titleClassName = 'text-[24px] sm:text-[30px] font-extrabold text-[#0D1B3E] tracking-tight leading-[1.2]',
  overrideItemConfig
}: HeadingLivingCharacterProps) {
  const cfg = getMergedHeadingAnimations(settings);
  const itemCfg: HeadingAnimationItemConfig = overrideItemConfig ||
    cfg.sections[sectionId] || {
      enabled: false,
      pose: 'none'
    };

  const isMasterEnabled = cfg.enabled !== false || Boolean(overrideItemConfig);
  const isSectionActive = isMasterEnabled && itemCfg.enabled !== false && itemCfg.pose !== 'none';
  const animate = cfg.preset !== 'static';
  const speedClass =
    cfg.speed === 'lively'
      ? 'gfk-speed-lively'
      : cfg.speed === 'gentle'
        ? 'gfk-speed-gentle'
        : 'gfk-speed-normal';

  const hasColorAnimation =
    isMasterEnabled &&
    itemCfg.enabled !== false &&
    Boolean(
      itemCfg.colorAnimation ||
        itemCfg.pose === 'color_wave' ||
        itemCfg.pose === 'fire_glow' ||
        itemCfg.showFire
    );

  // Position small black character strictly to the immediate left of heading by default
  const charPosition: 'front' | 'end' = itemCfg.characterPosition === 'end' ? 'end' : 'front';
  const characterNode = isSectionActive
    ? renderSilhouetteSvg(itemCfg.pose, itemCfg.bubbleText, animate, itemCfg.motionStyle)
    : null;

  const colorStyle = hasColorAnimation
    ? { backgroundImage: buildColorSweepGradient(itemCfg) }
    : undefined;

  return (
    <div className={`relative flex items-center flex-nowrap gap-2.5 min-w-0 ${speedClass} ${className}`}>
      {charPosition === 'front' && characterNode}

      <h2
        className={`relative min-w-0 break-words ${titleClassName} ${
          hasColorAnimation
            ? animate
              ? 'gfk-text-color-animate'
              : 'gfk-text-color-static'
            : ''
        }`}
        style={colorStyle}
      >
        {title}
      </h2>

      {charPosition === 'end' && characterNode}
    </div>
  );
}
