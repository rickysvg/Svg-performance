import Link from "next/link";
import { requireStaff, isAdmin } from "@/lib/roles";
import {
  listMemberTrendsForStaff,
  listDifficultyFeedbackForStaff,
  listAssignableUsers,
  listCoachAssignments,
} from "@/lib/reports";
import { SessionFeelReport } from "@/components/staff/SessionFeelReport";
import { EmptyState } from "@/components/EmptyState";
import { AssignCoachForm } from "@/components/staff/AssignCoachForm";

function formatWorkout(value: string | null) {
  if (!value) return "No workouts logged";
  return new Date(value).toLocaleString();
}

function workoutLine(complete: number, partial: number) {
  return `${complete} complete · ${partial} partial or unfinished`;
}

export default async function StaffReportsPage() {
  const staff = await requireStaff();
  const [trends, feedback, users, assignments] = await Promise.all([
    listMemberTrendsForStaff({ staffUserId: staff.id, staffRole: staff.role }),
    listDifficultyFeedbackForStaff({ staffUserId: staff.id, staffRole: staff.role }),
    isAdmin(staff) ? listAssignableUsers() : Promise.resolve([]),
    isAdmin(staff) ? listCoachAssignments() : Promise.resolve([]),
  ]);

  return (
    <main className="space-y-6">
      <div>
        <p className="text-xs uppercase tracking-wide text-muted">Staff</p>
        <h1 className="text-2xl">Member trends</h1>
        <p className="mt-2 text-sm text-muted">
          High-level counts only. Private food diaries are not listed here.
          Coaches see assigned members; admins see everyone.
        </p>
        <p className="mt-2 text-sm text-muted">
          A complete workout finished its plan. Partial or unfinished covers a short save,
          a saved partial session, and a draft that already has a logged set. Empty drafts
          stay out of the count. This week is Monday through Sunday, Mountain time, the
          same week as the comment queue. Last workout is the newest counted session.
        </p>
        <p className="mt-2 text-sm">
          <Link href="/staff/help" className="text-accent underline">
            Help requests
          </Link>
          {" · "}
          <Link href="/staff/coaching" className="text-accent underline">
            Coach notes
          </Link>
          {" · "}
          <Link href="#session-feel" className="text-accent underline">
            Session feel
          </Link>
          {isAdmin(staff) ? (
            <>
              {" · "}
              <Link href="/admin" className="text-accent underline">
                Pilot toolkit
              </Link>
            </>
          ) : null}
        </p>
      </div>

      {isAdmin(staff) ? (
        <section className="rounded-2xl border border-line bg-card p-5">
          <h2>Assign a coach</h2>
          <p className="mt-1 text-sm text-muted">
            Make a coach account with{" "}
            <code className="text-xs text-accent">npm run staff:promote -- coach@example.com coach</code>
            , then assign members here.
          </p>
          <div className="mt-4">
            <AssignCoachForm
              coaches={users.filter((row) => row.role === "coach" || row.role === "admin")}
              members={users.filter((row) => row.role === "member")}
            />
          </div>
          {assignments.length > 0 ? (
            <ul className="mt-4 space-y-1 text-sm text-muted">
              {assignments.map((row) => (
                <li key={row.id}>
                  {row.coach.email} → {row.member.email}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <SessionFeelReport feedback={feedback} />

      {trends.length === 0 ? (
        <EmptyState title="No members to report on yet">
          {staff.role === "coach"
            ? "An admin needs to assign members to you first."
            : "Create a member account, then return here."}
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {trends.map((row) => (
            <li key={row.userId} className="rounded-2xl border border-line bg-card p-4" data-member-trend={row.userId}>
              <p className="font-semibold">{row.displayName}</p>
              <p className="text-sm text-muted">{row.email}</p>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <div className="col-span-2">
                  <dt className="text-muted">Workouts this week</dt>
                  <dd className="font-medium" data-workouts-week>
                    {workoutLine(row.workoutsCompleteThisWeek, row.workoutsPartialThisWeek)}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted">Workouts all time</dt>
                  <dd className="font-medium" data-workouts-all>
                    {workoutLine(row.workoutsCompleteAllTime, row.workoutsPartialAllTime)}
                  </dd>
                </div>
                <div className="col-span-2" data-mobility-staff>
                  <dt className="text-muted">Mobility sessions</dt>
                  <dd className="font-medium">
                    {row.mobilitySessionsThisWeek} this week ({row.mobilityMinutesThisWeek} min) ·{" "}
                    {row.mobilitySessionsAllTime} all time ({row.mobilityMinutesAllTime} min)
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Lessons completed</dt>
                  <dd className="font-medium">{row.lessonsCompleted}</dd>
                </div>
                <div>
                  <dt className="text-muted">AI handoff flags</dt>
                  <dd className="font-medium">{row.aiHandoffFlags}</dd>
                </div>
                <div>
                  <dt className="text-muted">Open help requests</dt>
                  <dd className="font-medium">{row.openHelpRequests}</dd>
                </div>
              </dl>
              {row.recentDifficultyLabel ? (
                <p className="mt-3 text-sm text-muted">
                  Recent session feel: {row.recentDifficultyLabel}
                </p>
              ) : null}
              {row.tooEasyNote ? (
                <p className="mt-1 text-sm text-muted">{row.tooEasyNote}</p>
              ) : null}
              <p className="mt-3 text-xs text-muted" data-last-workout>
                Last workout: {formatWorkout(row.lastWorkoutAt)}
              </p>
              <Link
                href={`/staff/coaching?member=${row.userId}`}
                className="mt-2 inline-block text-sm text-accent underline"
              >
                Write coach notes
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
