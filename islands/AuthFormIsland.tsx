import { useState } from "preact/hooks";

export default function AuthFormIsland() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"user" | "manager" | "admin">("user");
  const [tonAddress, setTonAddress] = useState("");

  // Optional Dating & Geolocation Profile fields for Sign-Up
  const [age, setAge] = useState(25);
  const [educationLevel, setEducationLevel] = useState("Bachelors");
  const [build, setBuild] = useState("Athletic");
  const [preferences, setPreferences] = useState("Long-term, Crypto & Travel");
  const [lat, setLat] = useState<number>(-1.2921); // Default Nairobi, Kenya
  const [lng, setLng] = useState<number>(36.8219);
  const [locStatus, setLocStatus] = useState<string>("");

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const captureBrowserLocation = () => {
    if (!navigator.geolocation) {
      setLocStatus("Geolocation not supported by browser.");
      return;
    }
    setLocStatus("Acquiring GPS coordinates...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(Number(pos.coords.latitude.toFixed(6)));
        setLng(Number(pos.coords.longitude.toFixed(6)));
        setLocStatus("GPS location locked for Soko & Match distance!");
      },
      () => {
        setLocStatus("Using default coordinates (Nairobi, KE).");
      }
    );
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg("");

    const endpoint = mode === "signin" ? "/api/auth/signin" : "/api/auth/signup";
    const payload =
      mode === "signin"
        ? { email, password }
        : {
            email,
            password,
            role,
            tonAddress: tonAddress || undefined,
            age: Number(age),
            educationLevel,
            build,
            preferences,
            lat,
            lng,
          };

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Authentication failed. Please check your credentials.");
        setLoading(false);
        return;
      }

      // Default tab upon sign-in is 'trade'
      globalThis.location.href = "/?tab=trade";
    } catch (_err) {
      setErrorMsg("Network error connecting to HisaFX auth server.");
      setLoading(false);
    }
  };

  return (
    <div>
      {/* Tab Switcher */}
      <div class="grid grid-cols-2 gap-1 bg-gray-900 p-1 rounded-lg mb-6 border border-gray-800">
        <button
          type="button"
          onClick={() => {
            setMode("signin");
            setErrorMsg("");
          }}
          class={`py-2 text-xs font-bold uppercase rounded-md transition ${
            mode === "signin" ? "bg-blue-600 text-white" : "text-gray-400 hover:text-white"
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("signup");
            setErrorMsg("");
          }}
          class={`py-2 text-xs font-bold uppercase rounded-md transition ${
            mode === "signup" ? "bg-blue-600 text-white" : "text-gray-400 hover:text-white"
          }`}
        >
          Create Account
        </button>
      </div>

      {errorMsg && (
        <div class="mb-4 p-3 rounded-lg bg-rose-950/70 border border-rose-700 text-rose-300 text-xs">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} class="space-y-4">
        <div>
          <label class="block text-xs text-gray-400 mb-1">Email Address</label>
          <input
            type="email"
            required
            value={email}
            onInput={(e) => setEmail((e.target as HTMLInputElement).value)}
            placeholder="trader@hisafx.com"
            class="w-full bg-black border border-gray-700 focus:border-blue-500 rounded-lg px-3 py-2 text-sm outline-none"
          />
        </div>

        <div>
          <label class="block text-xs text-gray-400 mb-1">Password</label>
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onInput={(e) => setPassword((e.target as HTMLInputElement).value)}
            placeholder="••••••••"
            class="w-full bg-black border border-gray-700 focus:border-blue-500 rounded-lg px-3 py-2 text-sm outline-none"
          />
        </div>

        {mode === "signup" && (
          <>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs text-gray-400 mb-1">Platform Role (RBAC)</label>
                <select
                  value={role}
                  onChange={(e) =>
                    setRole((e.target as HTMLSelectElement).value as "user" | "manager" | "admin")
                  }
                  class="w-full bg-black border border-gray-700 rounded-lg px-3 py-2 text-xs"
                >
                  <option value="user">User (Trader / Soko / Match)</option>
                  <option value="manager">Manager (Liquidity & Escrow)</option>
                  <option value="admin">Admin (Full Reserve Control)</option>
                </select>
              </div>
              <div>
                <label class="block text-xs text-gray-400 mb-1">Personal TON Wallet (Optional)</label>
                <input
                  type="text"
                  value={tonAddress}
                  onInput={(e) => setTonAddress((e.target as HTMLInputElement).value)}
                  placeholder="EQ..."
                  class="w-full bg-black border border-gray-700 rounded-lg px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            {/* Match & Soko Geolocation Profile Fields */}
            <div class="pt-2 border-t border-gray-800">
              <div class="flex items-center justify-between mb-2">
                <span class="text-xs font-semibold text-gray-300">
                  Match & Soko Geolocation Profile
                </span>
                <button
                  type="button"
                  onClick={captureBrowserLocation}
                  class="text-[11px] text-blue-400 hover:underline"
                >
                  Use Current GPS
                </button>
              </div>
              {locStatus && <p class="text-[11px] text-emerald-400 mb-2">{locStatus}</p>}

              <div class="grid grid-cols-3 gap-2 mb-2">
                <div>
                  <label class="block text-[11px] text-gray-400 mb-1">Age</label>
                  <input
                    type="number"
                    min={18}
                    max={99}
                    value={age}
                    onInput={(e) => setAge(Number((e.target as HTMLInputElement).value))}
                    class="w-full bg-black border border-gray-700 rounded px-2 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label class="block text-[11px] text-gray-400 mb-1">Education</label>
                  <select
                    value={educationLevel}
                    onChange={(e) => setEducationLevel((e.target as HTMLSelectElement).value)}
                    class="w-full bg-black border border-gray-700 rounded px-2 py-1.5 text-xs"
                  >
                    <option value="High School">High School</option>
                    <option value="Bachelors">Bachelors</option>
                    <option value="Masters">Masters</option>
                    <option value="PhD">PhD</option>
                  </select>
                </div>
                <div>
                  <label class="block text-[11px] text-gray-400 mb-1">Build</label>
                  <select
                    value={build}
                    onChange={(e) => setBuild((e.target as HTMLSelectElement).value)}
                    class="w-full bg-black border border-gray-700 rounded px-2 py-1.5 text-xs"
                  >
                    <option value="Slim">Slim</option>
                    <option value="Athletic">Athletic</option>
                    <option value="Thick">Thick</option>
                    <option value="Average">Average</option>
                  </select>
                </div>
              </div>

              <input
                type="text"
                value={preferences}
                onInput={(e) => setPreferences((e.target as HTMLInputElement).value)}
                placeholder="Dating & lifestyle preferences..."
                class="w-full bg-black border border-gray-700 rounded px-3 py-1.5 text-xs"
              />
            </div>
          </>
        )}

        <button
          type="submit"
          disabled={loading}
          class="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold py-2.5 rounded-lg text-sm transition shadow-lg shadow-blue-900/30"
        >
          {loading
            ? "Authenticating..."
            : mode === "signin"
            ? "Sign In to Trade Terminal"
            : "Register & Launch Trade Terminal"}
        </button>
      </form>
    </div>
  );
}
