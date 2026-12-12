import { formatInt } from '../core/metrics';
import type { StrideSnapshot } from '../types/stride';

export function syncCalibrationUI(snap: StrideSnapshot, isNative: boolean): void {
  const { settings, sensor } = snap;
  const goalVal = document.getElementById('calib-goal-val');
  const goalSlider = document.getElementById('calib-goal-slider') as HTMLInputElement | null;
  const strideVal = document.getElementById('calib-stride-val');
  const strideSlider = document.getElementById('calib-stride-slider') as HTMLInputElement | null;

  if (goalVal) goalVal.textContent = formatInt(settings.dailyGoal);
  if (goalSlider) goalSlider.value = String(settings.dailyGoal);
  if (strideVal) strideVal.textContent = String(settings.strideCm);
  if (strideSlider) strideSlider.value = String(settings.strideCm);

  document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.preset) === settings.dailyGoal);
  });

  const sensorStatus = document.getElementById('calib-sensor-status');
  const permBtn = document.getElementById('calib-perm-btn');
  const hcRow = document.getElementById('calib-hc-row');
  const quickAddBtn = document.getElementById('calib-quickadd-btn');

  if (sensorStatus) {
    sensorStatus.textContent = sensor.statusText;
  }
  if (permBtn) {
    const needsPerm = isNative && sensor.available && !sensor.permissionGranted;
    permBtn.style.display = needsPerm ? 'inline-block' : 'none';
  }
  if (hcRow) {
    hcRow.style.display = isNative && sensor.healthConnectAvailable ? 'flex' : 'none';
  }
  if (quickAddBtn) {
    quickAddBtn.classList.toggle('active', settings.devQuickAdd);
    quickAddBtn.textContent = settings.devQuickAdd ? 'On' : 'Off';
  }
}

export function openCalibrationModal(snap: StrideSnapshot, isNative: boolean): void {
  syncCalibrationUI(snap, isNative);
  document.getElementById('calib-modal')?.classList.add('open');
}

export function closeCalibrationModal(): void {
  document.getElementById('calib-modal')?.classList.remove('open');
}
