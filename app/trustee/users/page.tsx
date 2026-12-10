"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ActionButton,
  EmptyState,
  FeedbackBanner,
  FieldLabel,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
  TextInput,
} from "@/components/ui/Primitives";

interface UserRow {
  id: string;
  email: string | null;
  name: string;
  role: string;
  status: string;
  centreId: string | null;
  isSynthetic: boolean;
  identityLinked: boolean;
  createdAt: string;
}

export default function TrusteeUsersPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<"SETTER" | "INVESTIGATOR" | "STUDENT">("SETTER");

  const [linkingUserId, setLinkingUserId] = useState<string | null>(null);
  const [linkClerkId, setLinkClerkId] = useState("");

  const loadUsers = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "20",
    });
    if (roleFilter) params.set("role", roleFilter);
    if (statusFilter) params.set("status", statusFilter);
    if (search.trim()) params.set("search", search.trim());

    const res = await fetch(`/api/v1/users?${params.toString()}`);
    if (res.ok) {
      const d = await res.json();
      setUsers(d.items ?? []);
      setTotal(d.total ?? 0);
    }
  }, [page, roleFilter, statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => void loadUsers(), 0);
    return () => clearTimeout(t);
  }, [loadUsers]);

  async function handleProvision(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/v1/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName.trim(),
        email: newEmail.trim().toLowerCase(),
        role: newRole,
        status: "ACTIVE",
      }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Provisioning failed" });
    } else {
      setNewName("");
      setNewEmail("");
      setFeedback({ tone: "success", message: `Provisioned ${newRole} account.` });
      void loadUsers();
    }
  }

  async function handleStatusChange(userId: string, status: "ACTIVE" | "SUSPENDED" | "DISABLED") {
    setFeedback(null);
    const res = await fetch(`/api/v1/users/${userId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) setFeedback({ tone: "error", message: d?.error?.message ?? "Status update failed" });
    else {
      setFeedback({ tone: "success", message: `Account updated to ${status}.` });
      void loadUsers();
    }
  }

  async function handleLinkClerk(e: React.FormEvent) {
    e.preventDefault();
    if (!linkingUserId || !linkClerkId.trim()) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/users/${linkingUserId}/link-identity`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clerkId: linkClerkId.trim() }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) setFeedback({ tone: "error", message: d?.error?.message ?? "Identity link failed" });
    else {
      setLinkingUserId(null);
      setLinkClerkId("");
      setFeedback({ tone: "success", message: "Clerk identity linked safely." });
      void loadUsers();
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Operational staff provisioning"
        title="Users & non-trustee roles"
        description="Provision operational staff (SETTER, INVESTIGATOR, STUDENT) and link verified Clerk identities. The five voting TRUSTEE identities are protected against unilateral creation, suspension, or replacement via API."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <Panel
        title="Provision operational identity"
        subtitle="Voting TRUSTEE roles and legacy ADMIN accounts cannot be provisioned from ordinary user management."
      >
        <form onSubmit={handleProvision} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <FieldLabel htmlFor="u-name">Full name</FieldLabel>
            <TextInput id="u-name" value={newName} onChange={(e) => setNewName(e.target.value)} required />
          </div>
          <div>
            <FieldLabel htmlFor="u-email">Email</FieldLabel>
            <TextInput id="u-email" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
          </div>
          <div>
            <FieldLabel htmlFor="u-role">Role</FieldLabel>
            <SelectInput
              id="u-role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as "SETTER" | "INVESTIGATOR" | "STUDENT")}
            >
              <option value="SETTER">SETTER</option>
              <option value="INVESTIGATOR">INVESTIGATOR</option>
              <option value="STUDENT">STUDENT</option>
            </SelectInput>
          </div>
          <ActionButton type="submit" variant="primary">
            Provision user
          </ActionButton>
        </form>
      </Panel>

      {linkingUserId && (
        <Panel title={`Link Clerk ID to user ${linkingUserId}`}>
          <form onSubmit={handleLinkClerk} className="flex flex-wrap gap-3 items-end">
            <div className="flex-1 min-w-[240px]">
              <FieldLabel htmlFor="link-cid">Clerk User ID (user_...)</FieldLabel>
              <TextInput
                id="link-cid"
                value={linkClerkId}
                onChange={(e) => setLinkClerkId(e.target.value)}
                placeholder="user_..."
                className="font-mono"
                required
              />
            </div>
            <ActionButton type="submit" variant="primary">Link identity</ActionButton>
            <ActionButton type="button" variant="secondary" onClick={() => setLinkingUserId(null)}>
              Cancel
            </ActionButton>
          </form>
        </Panel>
      )}

      <Panel
        title={`User directory (${total})`}
        rightSlot={
          <div className="flex items-center gap-2 font-mono text-[12px]">
            <ActionButton
              variant="secondary"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 text-[11px]"
            >
              Prev
            </ActionButton>
            <span className="text-[#A1A1AA]">Page {page}</span>
            <ActionButton
              variant="secondary"
              disabled={users.length < 20}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 text-[11px]"
            >
              Next
            </ActionButton>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
          <TextInput
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search name or email..."
          />
          <SelectInput
            value={roleFilter}
            onChange={(e) => {
              setPage(1);
              setRoleFilter(e.target.value);
            }}
          >
            <option value="">All roles</option>
            <option value="TRUSTEE">TRUSTEE</option>
            <option value="SETTER">SETTER</option>
            <option value="CENTRE_OPERATOR">CENTRE_OPERATOR</option>
            <option value="INVESTIGATOR">INVESTIGATOR</option>
            <option value="STUDENT">STUDENT</option>
            <option value="ADMIN">ADMIN (Legacy Retired)</option>
          </SelectInput>
          <SelectInput
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="PENDING">PENDING</option>
            <option value="SUSPENDED">SUSPENDED</option>
            <option value="DISABLED">DISABLED</option>
          </SelectInput>
        </div>

        {users.length === 0 ? (
          <EmptyState title="No users found" description="Adjust role, status, or search query." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-[#27272A] font-mono text-[11px] uppercase text-[#71717A]">
                  <th className="py-2.5 pr-4">User</th>
                  <th className="py-2.5 pr-4">Role</th>
                  <th className="py-2.5 pr-4">Identity</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {users.map((u) => {
                  const governanceProtected = u.role === "TRUSTEE" || u.role === "ADMIN";
                  return (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-4">
                        <div className="font-medium text-[#FAFAFA]">{u.name}</div>
                        <div className="font-mono text-[11px] text-[#71717A]">{u.email ?? u.id}</div>
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-[12px] text-[#FAFAFA]">{u.role}</td>
                      <td className="py-2.5 pr-4 font-mono text-[11px] text-[#A1A1AA]">
                        {u.identityLinked ? "LINKED" : u.isSynthetic ? "SYNTHETIC (UNLINKED)" : "UNLINKED"}
                      </td>
                      <td className="py-2.5 pr-4">
                        <StatusPill
                          tone={u.status === "ACTIVE" ? "success" : u.status === "SUSPENDED" ? "warning" : "danger"}
                          label={u.status}
                        />
                      </td>
                      <td className="py-2.5 text-right space-x-1.5">
                        {governanceProtected ? (
                          <StatusPill
                            tone="neutral"
                            label={u.role === "TRUSTEE" ? "GOVERNANCE LOCKED" : "RETIRED LEGACY"}
                          />
                        ) : (
                          <>
                            {!u.identityLinked && (
                              <ActionButton
                                variant="secondary"
                                onClick={() => setLinkingUserId(u.id)}
                                className="px-2 py-1 text-[11px]"
                              >
                                Link Clerk
                              </ActionButton>
                            )}
                            {u.status !== "SUSPENDED" ? (
                              <ActionButton
                                variant="danger"
                                onClick={() => handleStatusChange(u.id, "SUSPENDED")}
                                className="px-2 py-1 text-[11px]"
                              >
                                Suspend
                              </ActionButton>
                            ) : (
                              <ActionButton
                                variant="secondary"
                                onClick={() => handleStatusChange(u.id, "ACTIVE")}
                                className="px-2 py-1 text-[11px]"
                              >
                                Activate
                              </ActionButton>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
