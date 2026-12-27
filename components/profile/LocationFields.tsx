"use client";

export function LocationFields({
  city,
  address,
  latitude,
  longitude,
  onCityChange,
  onAddressChange,
  onLatitudeChange,
  onLongitudeChange,
  errors,
}: {
  city: string;
  address: string;
  latitude: string;
  longitude: string;
  onCityChange: (value: string) => void;
  onAddressChange: (value: string) => void;
  onLatitudeChange: (value: string) => void;
  onLongitudeChange: (value: string) => void;
  errors: Record<string, string>;
}) {
  return (
    <div className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="profile-city" className="text-sm font-bold text-stone-800">
            City <span className="font-normal text-stone-400">(optional)</span>
          </label>
          <input
            id="profile-city"
            autoComplete="address-level2"
            value={city}
            onChange={(event) => onCityChange(event.target.value)}
            className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
          />
          {errors.city && (
            <p className="mt-2 text-xs font-semibold text-red-700">
              {errors.city}
            </p>
          )}
        </div>
        <div>
          <label
            htmlFor="profile-address"
            className="text-sm font-bold text-stone-800"
          >
            Delivery address <span className="font-normal text-stone-400">(optional)</span>
          </label>
          <input
            id="profile-address"
            autoComplete="street-address"
            value={address}
            onChange={(event) => onAddressChange(event.target.value)}
            className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
          />
          {errors.address && (
            <p className="mt-2 text-xs font-semibold text-red-700">
              {errors.address}
            </p>
          )}
        </div>
      </div>
      <div>
        <p className="text-sm font-bold text-stone-800">
          Delivery coordinates <span className="font-normal text-stone-400">(optional)</span>
        </p>
        <p className="mt-1 text-xs leading-5 text-stone-500">
          Enter both values together. Leave both blank to remove saved coordinates.
        </p>
        <div className="mt-3 grid gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="profile-latitude"
              className="text-xs font-bold text-stone-600"
            >
              Latitude
            </label>
            <input
              id="profile-latitude"
              inputMode="decimal"
              value={latitude}
              onChange={(event) => onLatitudeChange(event.target.value)}
              placeholder="-90 to 90"
              className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              aria-invalid={Boolean(errors.latitude)}
            />
            {errors.latitude && (
              <p className="mt-2 text-xs font-semibold text-red-700">
                {errors.latitude}
              </p>
            )}
          </div>
          <div>
            <label
              htmlFor="profile-longitude"
              className="text-xs font-bold text-stone-600"
            >
              Longitude
            </label>
            <input
              id="profile-longitude"
              inputMode="decimal"
              value={longitude}
              onChange={(event) => onLongitudeChange(event.target.value)}
              placeholder="-180 to 180"
              className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              aria-invalid={Boolean(errors.longitude)}
            />
            {errors.longitude && (
              <p className="mt-2 text-xs font-semibold text-red-700">
                {errors.longitude}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
