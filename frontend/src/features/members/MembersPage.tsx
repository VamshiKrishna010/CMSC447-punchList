import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { FormAlert } from '../../components/FormAlert';
import { RoleChip } from '../../components/RoleChip';
import { ROLE_LABEL } from '../../lib/types';
import type { ProjectRole, ProjectSummary } from '../../lib/types';
import { canManagePermissions } from '../../lib/permissions';
import {
  useAddMember,
  useChangeRole,
  useMembers,
  useRemoveMember,
  useUserDirectory,
} from '../items/api';
import { errorCopy } from '../items/errors';

// SRS 4.3.3 / 4.2.5: the roster, with role changes for Admins.
export function MembersPage({ project }: { project: ProjectSummary }) {
  const members = useMembers(project.id);
  const changeRole = useChangeRole(project.id);
  const add = useAddMember(project.id);
  const remove = useRemoveMember(project.id);
  const [search, setSearch] = useState('');
  const [userId, setUserId] = useState('');
  const [newRole, setNewRole] = useState<ProjectRole>('collaborator');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const manage = canManagePermissions(project) && !project.is_archived;
  const directory = useUserDirectory(search, manage);
  const available = (directory.data ?? []).filter(
    (person) => person.is_active && !members.data?.some((member) => member.user_id === person.id),
  );
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-6 sm:px-6">
      <PageHeader kicker={project.name} title="Project Members" />
      {changeRole.isError && (
        <div className="mb-4">
          <FormAlert>{errorCopy(changeRole.error)}</FormAlert>
        </div>
      )}
      {manage && (
        <form
          aria-label="Add project member"
          className="project-panel mb-4 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (userId)
              add.mutate(
                { user_id: userId, role: newRole },
                {
                  onSuccess: () => {
                    setUserId('');
                    setSearch('');
                  },
                },
              );
          }}
        >
          <h2 className="t-h2">Add member</h2>
          <label className="grid gap-1">
            Search people
            <input
              className="min-h-11 rounded-control border border-field bg-paper px-3"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setUserId('');
              }}
            />
          </label>
          <label className="grid gap-1">
            Person
            <select
              className="min-h-11 rounded-control border border-field bg-paper px-3"
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
            >
              <option value="">Select a person</option>
              {available.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.first_name} {person.last_name} ({person.email})
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Role
            <select
              className="min-h-11 rounded-control border border-field bg-paper px-3"
              value={newRole}
              onChange={(event) => setNewRole(event.target.value as ProjectRole)}
            >
              {Object.entries(ROLE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {directory.isError && <FormAlert>Couldn't load the user directory.</FormAlert>}
          {add.isError && <FormAlert>{errorCopy(add.error)}</FormAlert>}
          <div>
            <Button type="submit" variant="primary" disabled={!userId} loading={add.isPending}>
              Add member
            </Button>
          </div>
        </form>
      )}
      {remove.isError && <FormAlert>{errorCopy(remove.error)}</FormAlert>}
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
                    <div className="flex items-center gap-2">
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
                      {confirmId === member.id ? (
                        <span className="flex items-center gap-2">
                          <span>Remove {name}?</span>
                          <Button
                            loading={remove.isPending}
                            onClick={() =>
                              remove.mutate(member.id, { onSuccess: () => setConfirmId(null) })
                            }
                          >
                            Confirm remove
                          </Button>
                          <Button onClick={() => setConfirmId(null)}>Cancel</Button>
                        </span>
                      ) : (
                        <Button onClick={() => setConfirmId(member.id)}>Remove</Button>
                      )}
                    </div>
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
