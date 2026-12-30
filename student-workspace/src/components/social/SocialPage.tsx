import React, { useEffect, useRef } from 'react';
import { mountSocial } from '../../../../social-core.mjs';
import '../../../../social.css';
import { apiFetch } from '../../lib/api.ts';
import { fireCounselSignInUrl, subscribeToFireCounselAuth } from '../../lib/firebase.ts';
import { saveProfilePhoto } from '../../lib/profilePhoto.ts';
import { studentProfileToSocialProfile } from '../../shared/socialLogic.ts';
import { normalizeSocialBootstrap } from '../../shared/socialNormalize.ts';
import type { SocialBootstrap, SocialProfile } from '../../shared/socialTypes.ts';
import type { UserProfile } from '../../shared/types.ts';

// The public social site and the Student Workspace mount exactly the same UI.
// Public articles remain readable without a workspace login; authenticated
// students share their one Firebase account and the same Neon social API.
export const SocialPage: React.FC<{ user: UserProfile }> = ({ user }) => {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current) return;
    let boot: SocialBootstrap | null = null;
    // The first paint uses the current workspace profile; once /bootstrap
    // resolves, `boot.me` is authoritative for identity updates below.
    const meProfile: SocialProfile = studentProfileToSocialProfile(user);
    return mountSocial(root.current, {
      user: meProfile,
      api: async (path: string, init: RequestInit = {}) => {
        const data = await apiFetch<unknown>(path, init);
        if (path.endsWith('/bootstrap')) { boot = normalizeSocialBootstrap(data); return boot; }
        return data;
      },
      subscribe: (callback: (account: unknown) => void) => subscribeToFireCounselAuth((account) => {
        if (!account) callback(null);
        else if (account.uid === user.id) callback(boot?.me || meProfile);
        else callback({ id: account.uid, displayName: account.displayName, avatarUrl: account.photoURL });
      }),
      signIn: () => { window.location.href = fireCounselSignInUrl('social.html'); },
      savePhoto: saveProfilePhoto,
    });
  }, [user]);
  return <div ref={root} className="fc-social-workspace" />;
};
