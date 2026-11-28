import AuthGate from "@/components/auth/auth-gate";
import CalendarApp from "@/components/calendar/calendar-app";

export default function Home() {
  return (
    <AuthGate>
      <CalendarApp />
    </AuthGate>
  );
}
