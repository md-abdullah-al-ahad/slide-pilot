import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

export function SlidePilotLogo({ className = "h-7 w-7", ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path
        d="M5 7L14 16L5 25V7Z"
        fill="currentColor"
      />
      <path
        d="M14 7L24 16L14 25V19.5L18.2 16L14 12.5V7Z"
        fill="currentColor"
      />
      <path
        d="M22.5 11.5L27.5 16L22.5 20.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
