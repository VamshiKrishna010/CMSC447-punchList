import { useState } from 'react';
import { Button } from '../../components/Button';
import { PageHeader } from '../../components/PageHeader';
import { ErrorState } from '../../components/ErrorState';
import { FormAlert } from '../../components/FormAlert';
import { RoleChip } from '../../components/RoleChip';
import { ROLE_LABEL } from '../../lib/types';
import type { ProjectRole, ProjectSummary } from '../../lib/types';
import { canManagePermissions } from '../../lib/permissions';
import {
  useAddMember,
  useChangeRole,
  useMemberDirectory,
  useMembers,
  useRemoveMember,
} from '../items/api';
import { errorCopy } from '../items/errors';

const selectClass = 'min-h-11 rounded-control border border-field bg-paper px-3';
export function MembersPage({ project }: { project: ProjectSummary }) {
  const members = useMembers(project.id);
  const changeRole = useChangeRole(project.id);
  const remove = useRemoveMember(project.id);
  const manage = canManagePermissions(project) && !project.is_archived;
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-6 sm:px-6">
      <PageHeader kicker={project.name} title="Project Members" />
      {manage && members.isSuccess && (
        <AddMember
          key={project.id}
          projectId={project.id}
          memberIds={members.data.map((member) => member.user_id)}
        />
      )}
      {remove.isError && <FormAlert>{errorCopy(remove.error)}</FormAlert>}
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
              const lastAdmin =
                member.role === 'admin' &&
                members.data.filter((entry) => entry.role === 'admin').length === 1;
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
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="grid gap-1 text-sm">
                        <span className="sr-only">Role for {name}</span>
                        <select
                          className={selectClass}
                          value={member.role}
                          disabled={lastAdmin || changeRole.isPending || remove.isPending}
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
                      {!lastAdmin && (
                        <Button
                          variant="quiet"
                          aria-label={`Remove ${name}`}
                          disabled={remove.isPending || changeRole.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Remove ${name} from this project? Their unfinished items will become unassigned.`,
                              )
                            ) {
                              remove.mutate(member.id);
                            }
                          }}
                        >
                          Remove
                        </Button>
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

function AddMember({ projectId, memberIds }: { projectId: string; memberIds: string[] }) {
  const [search, setSearch] = useState('');
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<ProjectRole>('collaborator');
  const directory = useMemberDirectory(search.trim());
  const add = useAddMember(projectId);
  const candidates = (directory.data ?? []).filter(
    (user) => user.is_active && !memberIds.includes(user.id),
  );
  const selected = candidates.some((user) => user.id === userId) ? userId : '';

  return (
    <section
      aria-label="Add a project member"
      className="mb-5 rounded-tile border border-rule bg-paper p-5"
    >
      <h2 className="t-strong mb-3">Add a project member</h2>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (selected && !add.isPending) {
            add.mutate({ user_id: selected, role }, { onSuccess: () => setUserId('') });
          }
        }}
      >
        <label className="grid gap-1 text-sm">
          Search by name or email
          <input
            type="search"
            className={selectClass}
            maxLength={100}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setUserId('');
            }}
          />
        </label>
        <label className="grid min-w-0 gap-1 text-sm">
          Person
          <select
            className={selectClass}
            value={selected}
            onChange={(event) => setUserId(event.target.value)}
          >
            <option value="">Select a person</option>
            {candidates.map((user) => (
              <option key={user.id} value={user.id}>
                {user.first_name} {user.last_name} ({user.email})
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Project role
          <select
            className={selectClass}
            value={role}
            onChange={(event) => setRole(event.target.value as ProjectRole)}
          >
            {Object.entries(ROLE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" disabled={!selected} loading={add.isPending}>
          Add member
        </Button>
      </form>
      {directory.isPending && (
        <p role="status" className="t-meta mt-2">
          Loading people?
        </p>
      )}
      {directory.isError && (
        <ErrorState message="Couldn't load people." refetch={directory.refetch} />
      )}
      {directory.isSuccess && !candidates.length && (
        <p className="t-meta mt-2">No eligible people found.</p>
      )}
      {add.isError && <FormAlert>{errorCopy(add.error)}</FormAlert>}
    </section>
  );
}
