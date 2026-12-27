import { AuthCard } from "../../../components/auth/AuthCard";
import { RegisterForm } from "../../../components/auth/RegisterForm";

export default function RegisterPage() {
  return (
    <AuthCard
      eyebrow="Create your account"
      title="Meet your food guide."
      description="Set the basics now. You can refine your delivery and food preferences later."
    >
      <RegisterForm />
    </AuthCard>
  );
}
