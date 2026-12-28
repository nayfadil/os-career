import React from "react";

export function BrandMark() {
  return (
    <div className="brand-lockup">
      <svg
        width="36"
        height="36"
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
        className="brand-svg"
      >
        <rect width="36" height="36" rx="10" fill="#1D4ED8" />
        <path
          d="M24.5 22.8A9 9 0 1 1 23.8 11.4"
          stroke="#FFFFFF"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <circle cx="25.5" cy="12" r="3.4" fill="#5EEAD4" stroke="#1D4ED8" strokeWidth="1.4" />
      </svg>
      <div>
        <div className="wordmark">
          <span className="wordmark-os">OS</span> Career
        </div>
        <div className="wordmark-sub">Private career workspace</div>
      </div>
    </div>
  );
}
