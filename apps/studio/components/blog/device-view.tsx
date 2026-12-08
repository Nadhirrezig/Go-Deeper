"use client";

import { useState, type ReactNode } from "react";

/** How wide a post is shown in the studio: a computer's page, or a phone's. */
export type Device = "computer" | "phone";

const DEVICES: { value: Device; name: string; icon: ReactNode }[] = [
  {
    value: "computer",
    name: "Ordinateur",
    icon: (
      <svg
        viewBox="0 0 20 20"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden="true"
      >
        <rect x="2.5" y="3.5" width="15" height="10" rx="1.5" />
        <path d="M7 17h6M10 13.5V17" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    value: "phone",
    name: "Téléphone",
    icon: (
      <svg
        viewBox="0 0 20 20"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden="true"
      >
        <rect x="5.5" y="2.5" width="9" height="15" rx="2" />
        <path d="M9 15h2" strokeLinecap="round" />
      </svg>
    ),
  },
];

/** "Ordinateur | Téléphone". */
export function DeviceSwitch({
  device,
  onChange,
}: {
  device: Device;
  onChange: (device: Device) => void;
}) {
  return (
    <div role="group" aria-label="Affichage" className="flex rounded-xl bg-zinc-900/5 p-0.5">
      {DEVICES.map(({ value, name, icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={device === value}
          onClick={() => onChange(value)}
          className={
            "flex h-8 items-center gap-1.5 rounded-[0.625rem] px-2.5 text-sm font-medium transition " +
            (device === value
              ? "bg-white text-zinc-900 shadow-sm"
              : "text-zinc-600 hover:text-zinc-900")
          }
        >
          {icon}
          {name}
        </button>
      ))}
    </div>
  );
}

/**
 * The post at a computer's width, or at a phone's (390 px, in a phone's frame): its blocks and its
 * cover follow the width they get (container queries in globals.css).
 */
export function DeviceFrame({ device, children }: { device: Device; children: ReactNode }) {
  return (
    <div className="device-frame min-w-0" data-device={device}>
      {children}
    </div>
  );
}

/** The preview's frame, with its own switch. */
export function DevicePreview({ children }: { children: ReactNode }) {
  const [device, setDevice] = useState<Device>("computer");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <DeviceSwitch device={device} onChange={setDevice} />
      </div>
      <DeviceFrame device={device}>{children}</DeviceFrame>
    </div>
  );
}
