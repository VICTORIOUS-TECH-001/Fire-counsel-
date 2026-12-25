import React, { createContext, useContext } from 'react';
import {
  DEFAULT_WORKSPACE_COPY,
  DEFAULT_WORKSPACE_SETTINGS,
} from '../shared/defaultConfig.ts';
import type { PublicWorkspaceConfig, WorkspaceCopy, WorkspaceSettingsConfig } from '../shared/types.ts';

interface WorkspaceConfigContextValue {
  copy: WorkspaceCopy;
  workspace: WorkspaceSettingsConfig;
  version: number;
  publishedAt: string | null;
}

const WorkspaceConfigContext = createContext<WorkspaceConfigContextValue>({
  copy: DEFAULT_WORKSPACE_COPY,
  workspace: DEFAULT_WORKSPACE_SETTINGS,
  version: 1,
  publishedAt: null,
});

export const WorkspaceConfigProvider: React.FC<{
  config: PublicWorkspaceConfig | null;
  children: React.ReactNode;
}> = ({ config, children }) => {
  const value: WorkspaceConfigContextValue = {
    copy: config?.copy ?? DEFAULT_WORKSPACE_COPY,
    workspace: config?.workspace ?? DEFAULT_WORKSPACE_SETTINGS,
    version: config?.version ?? 1,
    publishedAt: config?.publishedAt ?? null,
  };
  return (
    <WorkspaceConfigContext.Provider value={value}>
      {children}
    </WorkspaceConfigContext.Provider>
  );
};

export function useWorkspaceConfig() {
  return useContext(WorkspaceConfigContext);
}
