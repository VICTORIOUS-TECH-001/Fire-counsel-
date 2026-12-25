import React from 'react';

/** Fire Counsel's official flame emblem, matching the main site branding. */
export const FireCounselLogo: React.FC<{ className?: string }> = ({ className = 'w-9 h-9' }) => (
  <img
    src="/assets/images/fire-counsel-flame.png"
    alt=""
    aria-hidden="true"
    className={`${className} object-contain shrink-0`}
  />
);
