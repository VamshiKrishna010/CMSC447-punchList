import { Button } from '../../components/Button';
import { ProjectPermission } from './ProjectPermission';
import type { ItemAccess } from '../../lib/permissions';

export function ProjectActions({ projectId }: { projectId: string }) {
  return (
    <div className="my-5 flex flex-wrap gap-3">
      <ProjectPermission projectId={projectId} permission="canCreateItems">
        <Button disabled title="Punch item creation is not implemented yet.">
          Create Punch Item
        </Button>
      </ProjectPermission>
      <ProjectPermission projectId={projectId} permission="canAssignItems">
        <Button disabled title="Assignment management is not implemented yet.">
          Assign Punch Items
        </Button>
      </ProjectPermission>
      <ProjectPermission projectId={projectId} permission="canManagePermissions">
        <Button to={`/projects/${projectId}/members`}>Manage Permissions</Button>
      </ProjectPermission>
    </div>
  );
}

export function ItemActions({ projectId, item }: { projectId: string; item: ItemAccess }) {
  return (
    <div className="my-5 flex flex-wrap gap-3">
      <ProjectPermission projectId={projectId} item={item} permission="canUpdateItems">
        <Button disabled title="Item editing is not implemented yet.">
          Update Work
        </Button>
      </ProjectPermission>
      <ProjectPermission projectId={projectId} item={item} permission="canAssignItems">
        <Button disabled title="Assignment management is not implemented yet.">
          Assign Item
        </Button>
      </ProjectPermission>
      <ProjectPermission projectId={projectId} item={item} permission="canMarkReadyForReview">
        <Button disabled title="The API does not support a ready-for-review state yet.">
          Mark Ready for Review
        </Button>
      </ProjectPermission>
      <ProjectPermission projectId={projectId} item={item} permission="canCloseItems">
        <Button disabled title="Verification and closing are not implemented yet.">
          Close Item
        </Button>
      </ProjectPermission>
    </div>
  );
}
