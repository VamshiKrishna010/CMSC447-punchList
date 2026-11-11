import { PageHeader } from '../../components/PageHeader';
import { ErrorState } from '../../components/ErrorState';
import { FormAlert } from '../../components/FormAlert';
import { RoleChip } from '../../components/RoleChip';
import { ROLE_LABEL } from '../../lib/types';
import type { ProjectRole, ProjectSummary } from '../../lib/types';
import { canManagePermissions } from '../../lib/permissions';
import { useChangeRole, useMembers } from '../items/api';
import { errorCopy } from '../items/errors';

// SRS 4.3.3 / 4.2.5: the roster, with role changes for Admins.
export function MembersPage({ project }: { project: ProjectSummary }) {
  const members = useMembers(project.id);
  const changeRole = useChangeRole(project.id);
  const manage = canManagePermissions(project) && !project.is_archived;
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-6 sm:px-6">
      <PageHeader kicker={project.name} title="Project Members" />
      {changeRole.isError && (
        <div className="mb-4">
          <FormAlert>{errorCopy(changeRole.error)}</FormAlert>
        </div>
      )}
      <section aria-label="Members" className="rounded-tile border border-rule bg-paper">
        {members.isPending ? (
          <p role="status" className="p-5">
            Loading members…
          </p>
        ) : members.isError ? (
          <ErrorState message="Couldn't load project members." refetch={members.refetch} />
        ) : (
          <ul>
            {members.data.map((member) => {
              const name = `${member.first_name} ${member.last_name}`;
              return (
                <li
                  key={member.id}
                  className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-3.5 last:border-0"
                >
                  <div className="min-w-0">
                    <p className="t-strong">{name}</p>
                    <p className="t-meta text-graphite">
                      {member.company.name} · {member.email}
                      {member.invitation_pending && ' · Invitation pending'}
                      {!member.is_active && ' · Deactivated'}
                    </p>
                  </div>
                  {manage ? (
                    <label className="grid gap-1 text-sm">
                      <span className="sr-only">Role for {name}</span>
                      <select
                        className="min-h-11 rounded-control border border-field bg-paper px-3"
                        value={member.role}
                        disabled={changeRole.isPending}
                        onChange={(event) =>
                          changeRole.mutate({
                            memberId: member.id,
                            role: event.target.value as ProjectRole,
                          })
                        }
                      >
                        {Object.entries(ROLE_LABEL).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <RoleChip role={member.role} />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
