// Standalone preview harness for the redesigned Student Profile tab.
// Renders SettingsPage with a stub student and no auth so the layout can be
// inspected without signing in. Not part of the built dashboard bundle.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { SettingsPage } from '../components/SettingsPage.tsx';
import { WorkspaceConfigProvider } from '../lib/workspaceConfig.tsx';
import type { UserProfile } from '../shared/types.ts';
import './preview-profile.css';

const stubUser: UserProfile = {
  id: 'preview-uid',
  email: 'hillarymmaka@gmail.com',
  username: 'mmaka_hillary',
  fullName: 'Hillary',
  institution: 'University of Nigeria, Enugu Campus',
  academicLevel: '200 Level',
  avatarUrl: null,
  role: 'student',
  faculty: 'Law',
  department: 'Law',
  bio: '',
  headline: 'Law Student',
  studentNumber: 'FC/2024/0187',
};

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <div className="dark">
      <WorkspaceConfigProvider config={null}>
        <div className="min-h-screen bg-[#F6F5F2] dark:bg-[#040406] text-[#141416] dark:text-[#F4F3F0] px-4 sm:px-8 py-8">
          <div className="max-w-5xl mx-auto">
            <SettingsPage
              user={stubUser}
              health={null}
              onUserUpdated={() => {}}
              onSignOut={() => {}}
            />
          </div>
        </div>
      </WorkspaceConfigProvider>
    </div>
  </React.StrictMode>
);
