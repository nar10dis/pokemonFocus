import { AuthShell } from "@/components/auth-shell"
import { LoginForm } from "@/components/login-form"
import { NewTrainerForm } from "@/components/new-trainer-form"
import { SpriteAnimation } from "@/components/sprite-animation"
import { isLocalMode } from "@/lib/data-mode"
import { overworldFrames } from "@/lib/assets"

export default function Home() {
  return (
    <AuthShell
      left={
        <SpriteAnimation
          frames={overworldFrames("ho-oh", 7)}
          width={63}
          height={62}
          scale={4}
          alt="Ho-Oh en vol"
        />
      }
      right={
        <SpriteAnimation
          frames={overworldFrames("lugia", 7)}
          width={63}
          height={61}
          scale={4}
          alt="Lugia en vol"
        />
      }
    >
      {/* mode local : pas de compte, un dresseur par appareil */}
      {isLocalMode ? <NewTrainerForm /> : <LoginForm />}
    </AuthShell>
  )
}
