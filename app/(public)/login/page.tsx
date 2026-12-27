
import { AuthCard } from "../../../components/auth/AuthCard";
import { LoginForm } from "../../../components/auth/LoginForm";

export default function LoginPage() {
  return (
    <AuthCard
      eyebrow="Welcome back"
      title="Sign in to Twiggy."
      description="Continue discovering food and managing your orders."
    >
      <LoginForm />
    </AuthCard>
  );
}
