import './workspace-modules.css';
// Ensure the Figma overrides are loaded after lazy workspace module styles.
import '../figma-system.css';
import type { WorkspaceModuleProps } from './workspace/types';
import { FinanceHub } from './workspace/FinanceHub';
import { WorkspaceSection } from './workspace/WorkspaceSection';

export default function WorkspaceModule({
  section,
  language,
  openCreateSignal = 0,
  quickAddType = '',
  onCreateSignalHandled,
}: WorkspaceModuleProps) {
  if (section === 'finance') {
    return (
      <FinanceHub
        language={language}
        openCreateSignal={openCreateSignal}
        quickAddType={quickAddType}
        onCreateSignalHandled={onCreateSignalHandled}
      />
    );
  }

  return (
    <WorkspaceSection
      section={section}
      language={language}
      openCreateSignal={openCreateSignal}
      quickAddType={quickAddType}
      onCreateSignalHandled={onCreateSignalHandled}
    />
  );
}
