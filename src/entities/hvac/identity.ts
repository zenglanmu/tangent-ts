// `TCH_IDENTITY` enthalpy-humidity chart entity.
//
// Persisted body (version 4): dataVersion, point3d,
// one double (atmospheric pressure), eight ushorts (colors), four doubles
// (line intervals), six booleans (draw switches), handle, plain label and
// (version > 3) a trailing scale factor.
//
// The 2D view is the fixed chart layout: frame, saturation curve, humidity
// ratio and isothermal lines, relative-humidity curves, enthalpy lines,
// title texts, water-vapour pressure scales and the heat-moisture ratio
// auxiliary scale. All geometry is built in chart units and scaled about
// the stored insertion point.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface IdentityData {
  version: number;
  dataVersion: number;
  position: Point3;
  double1: number;
  ushorts: number[];
  doubles: number[];
  flags: boolean[];
  label: string;
  scaleFactor: number;
  scale: number;
  base: number;
}

const HALF_PI = Math.PI / 2;
const NEG_HALF_PI = -Math.PI / 2;
const TWO_PI = Math.PI * 2;
const MAX_POINT = 1e12;

function saturationPressure(temperature: number): number {
  const kelvin = temperature + 273.15;
  const logKelvin = Math.log(kelvin);
  if (temperature + 1e-5 <= 0 || temperature >= 200.00001) {
    return Math.pow(2.718282,
      -5674.5359 / kelvin + 6.3925247 +
      (-0.9677843 * 0.01) * kelvin +
      (0.62215701 * 1e-6) * kelvin * kelvin +
      (0.20747825 * 1e-18) * kelvin * kelvin * kelvin +
      (-0.9484024 * 1e-12) * Math.pow(kelvin, 4) +
      4.1635019 * logKelvin);
  }
  return Math.pow(2.718282,
    -5800.2206 / kelvin + 1.3914993 +
    (-0.048640239) * kelvin +
    (0.41764768 * 1e-4) * kelvin * kelvin +
    (-0.14452093 * 1e-7) * kelvin * kelvin * kelvin +
    6.5459673 * logKelvin);
}

function dewPointFromPressure(pressure: number): number {
  if (!(pressure > 0)) return 0;
  const logPressure = Math.log(pressure);
  if (pressure <= 611.17) return 0.37 * logPressure * logPressure + 7.0322 * logPressure - 60.45;
  return 1.1689 * logPressure * logPressure - 35.957 - 1.8726 * logPressure;
}

function temperatureFromSaturationPressure(target: number): number {
  let bracket = -40;
  let low = -40;
  let high = -30;
  for (;;) {
    low = bracket;
    high = bracket + 10;
    const lowPressure = saturationPressure(low);
    const highPressure = saturationPressure(high);
    if (!(target < lowPressure || highPressure < target)) break;
    bracket += 10;
    if (bracket >= 71) break;
  }
  let width = high - low;
  for (let index = 0; index < 1000; index += 1) {
    if (Math.abs(width) <= 0.0001) break;
    const highPressure = saturationPressure(high);
    const lowPressure = saturationPressure(low);
    const next = high - ((highPressure - target) / (highPressure - lowPressure)) * width;
    width = next - high;
    low = high;
    high = next;
  }
  if (Math.abs(saturationPressure(low) - target) <= Math.abs(saturationPressure(high) - target)) {
    return low;
  }
  return high;
}

function wetBulbTemperature(pressure: number, enthalpy: number): number {
  const saturatedEnthalpy = (temperature: number): number => {
    const vapor = saturationPressure(temperature);
    let humidity = (vapor / (pressure - vapor)) * 0.622 * 1000;
    if (humidity < 1e-5) humidity = 1e-5;
    return (temperature * 1.84 + 2500) * (humidity / 1000) + temperature * 1.01;
  };
  let bracket = -40;
  let low = -40;
  let high = -30;
  for (;;) {
    low = bracket;
    high = bracket + 10;
    if (!(enthalpy < saturatedEnthalpy(low) || saturatedEnthalpy(high) < enthalpy)) break;
    bracket += 10;
    if (bracket >= 71) break;
  }
  let bestError = 100;
  let best = -1;
  for (let temperature = low; temperature <= high; temperature += 0.05) {
    const error = Math.abs(saturatedEnthalpy(temperature) - enthalpy);
    if (error <= bestError && bestError !== error) {
      bestError = error;
      best = temperature;
    }
  }
  return best;
}

function temperatureFromEnthalpyRh(pressure: number, enthalpy: number, rh: number): number {
  const enthalpyAt = (temperature: number): number => {
    const vapor = saturationPressure(temperature);
    let humidity = ((vapor * rh) / (pressure - vapor * rh)) * 0.622 * 1000;
    if (humidity < 1e-5) humidity = 1e-5;
    return (temperature * 1.84 + 2500) * (humidity / 1000) + temperature * 1.01;
  };
  let bracket = -40;
  let low = -40;
  let high = -30;
  for (;;) {
    low = bracket;
    high = bracket + 10;
    if (!(enthalpy < enthalpyAt(low) || enthalpyAt(high) < enthalpy)) break;
    bracket += 10;
    if (bracket >= 71) break;
  }
  let width = high - low;
  let result = -1;
  for (let index = 0; index < 1000; index += 1) {
    if (Math.abs(width) <= 0.0001) break;
    const highEnthalpy = enthalpyAt(high);
    const lowEnthalpy = enthalpyAt(low);
    const next = high - ((highEnthalpy - enthalpy) / (highEnthalpy - lowEnthalpy)) * width;
    width = next - high;
    low = high;
    high = next;
    result = next;
  }
  return result;
}

class AirState {
  readonly pressure: number;
  dryBulb = 0;
  dewPoint = 0;
  wetBulb = 0;
  relativeHumidity = 0.5;
  humidityRatio = 0;
  enthalpy = 0;
  vaporPressure = 0;
  saturatedHumidity = 0;
  saturatedVaporPressure = 0;
  density = 0;

  constructor(pressure: number) {
    this.pressure = pressure;
    this.setDryBulbRh(20, 0.5);
  }

  private updateDensity(temperature: number, humidityRatio: number): void {
    let humidity = humidityRatio;
    if (humidity < 1e-5) humidity = 1e-5;
    this.density = (this.pressure * 0.00348 -
      (this.pressure / (humidity + 622.0)) * humidity * 0.00132) / (temperature + 273.13);
  }

  setDryBulbRh(dryBulb: number, relativeHumidity: number): void {
    this.relativeHumidity = relativeHumidity;
    this.dryBulb = dryBulb;
    const vapor = saturationPressure(dryBulb);
    this.saturatedVaporPressure = vapor;
    const partial = vapor * relativeHumidity;
    this.vaporPressure = partial;
    this.humidityRatio = ((relativeHumidity * 0.622 * vapor) /
      (this.pressure - relativeHumidity * vapor)) * 1000;
    this.saturatedHumidity = (vapor * 0.622 / (this.pressure - vapor)) * 1000;
    let humidity = this.humidityRatio;
    if (humidity < 1e-5) humidity = 1e-5;
    this.enthalpy = (dryBulb * 1.84 + 2500) * (humidity / 1000) + dryBulb * 1.01;
    this.dewPoint = dewPointFromPressure(partial);
    this.wetBulb = wetBulbTemperature(this.pressure, this.enthalpy);
    this.updateDensity(dryBulb, this.humidityRatio);
  }

  setDryBulbHumidity(dryBulb: number, humidityRatio: number): void {
    this.dryBulb = dryBulb;
    this.humidityRatio = humidityRatio;
    const vapor = saturationPressure(dryBulb);
    this.saturatedVaporPressure = vapor;
    let humidity = humidityRatio;
    if (humidity < 1e-5) humidity = 1e-5;
    this.enthalpy = (dryBulb * 1.84 + 2500) * (humidity / 1000) + dryBulb * 1.01;
    const ratio = humidity / 1000;
    this.relativeHumidity = (this.pressure * ratio) / (vapor * (ratio + 0.622));
    this.vaporPressure = (this.pressure / (humidity + 622.0)) * humidity;
    this.dewPoint = dewPointFromPressure(this.vaporPressure);
    this.wetBulb = wetBulbTemperature(this.pressure, this.enthalpy);
    this.saturatedHumidity = (vapor * 0.622 / (this.pressure - vapor)) * 1000;
    this.updateDensity(dryBulb, humidityRatio);
  }

  setHumidityRh(humidityRatio: number, relativeHumidity: number): void {
    let humidity = humidityRatio;
    let rh = relativeHumidity;
    if (humidity < 1e-5) humidity = 1e-5;
    if (rh < 0.1) rh = 0.1;
    const pressure = this.pressure;
    this.relativeHumidity = rh;
    const ratio = humidity / 1000;
    this.humidityRatio = humidity;
    this.vaporPressure = (ratio * pressure) / (ratio + 0.622);
    this.saturatedVaporPressure = this.vaporPressure / rh;
    this.saturatedHumidity = ((this.saturatedVaporPressure * 0.622) /
      (pressure - this.saturatedVaporPressure)) * 1000;
    this.dewPoint = dewPointFromPressure(this.vaporPressure);
    this.dryBulb = temperatureFromSaturationPressure(this.saturatedVaporPressure);
    this.enthalpy = (this.dryBulb * 1.84 + 2500) * (humidity / 1000) + this.dryBulb * 1.01;
    this.wetBulb = wetBulbTemperature(pressure, this.enthalpy);
    this.updateDensity(this.dryBulb, humidity);
  }

  setEnthalpyHumidity(enthalpy: number, humidityRatio: number): void {
    this.enthalpy = enthalpy;
    this.humidityRatio = humidityRatio;
    const ratio = humidityRatio / 1000;
    this.vaporPressure = (ratio * this.pressure) / (ratio + 0.622);
    this.dewPoint = dewPointFromPressure(this.vaporPressure);
    this.dryBulb = (enthalpy - (humidityRatio * 2500) / 1000) /
      ((humidityRatio * 1.84) / 1000 + 1.01);
    this.saturatedVaporPressure = saturationPressure(this.dryBulb);
    this.relativeHumidity = this.vaporPressure / this.saturatedVaporPressure;
    this.saturatedHumidity = (this.saturatedVaporPressure * 0.622 /
      (this.pressure - this.saturatedVaporPressure)) * 1000;
    this.wetBulb = wetBulbTemperature(this.pressure, enthalpy);
    this.updateDensity(this.dryBulb, humidityRatio);
  }

  setRhEnthalpy(relativeHumidity: number, enthalpy: number): void {
    this.enthalpy = enthalpy;
    this.relativeHumidity = relativeHumidity;
    this.dryBulb = temperatureFromEnthalpyRh(this.pressure, enthalpy, relativeHumidity);
    const vapor = saturationPressure(this.dryBulb);
    this.saturatedVaporPressure = vapor;
    const partial = vapor * relativeHumidity;
    this.vaporPressure = partial;
    this.dewPoint = dewPointFromPressure(partial);
    this.humidityRatio = (partial * 621.98) / (this.pressure - partial);
    this.saturatedHumidity = (vapor * 0.622 / (this.pressure - vapor)) * 1000;
    this.wetBulb = wetBulbTemperature(this.pressure, enthalpy);
    this.updateDensity(this.dryBulb, this.humidityRatio);
  }

  setDryBulbEnthalpy(dryBulb: number, enthalpy: number): void {
    this.dryBulb = dryBulb;
    this.enthalpy = enthalpy;
    this.humidityRatio = (enthalpy - dryBulb * 1.01) * 1000 / (dryBulb * 1.84 + 2500);
    this.vaporPressure = (this.humidityRatio * this.pressure) / (this.humidityRatio + 622.0);
    this.dewPoint = dewPointFromPressure(this.vaporPressure);
    const vapor = saturationPressure(dryBulb);
    this.saturatedVaporPressure = vapor;
    this.relativeHumidity = this.vaporPressure / vapor;
    this.saturatedHumidity = (vapor * 0.622 / (this.pressure - vapor)) * 1000;
    this.wetBulb = wetBulbTemperature(this.pressure, enthalpy);
    this.updateDensity(dryBulb, this.humidityRatio);
  }

  setDryBulbVaporPressure(dryBulb: number, vaporPressure: number): void {
    this.vaporPressure = vaporPressure;
    this.dryBulb = dryBulb;
    const vapor = saturationPressure(dryBulb);
    this.saturatedVaporPressure = vapor;
    this.dewPoint = dewPointFromPressure(vaporPressure);
    this.relativeHumidity = vaporPressure / vapor;
    this.humidityRatio = ((this.relativeHumidity * 0.622 * vapor) /
      (this.pressure - this.relativeHumidity * vapor)) * 1000;
    let humidity = this.humidityRatio;
    if (humidity < 1e-5) humidity = 1e-5;
    this.enthalpy = (dryBulb * 1.84 + 2500) * (humidity / 1000) + dryBulb * 1.01;
    this.wetBulb = wetBulbTemperature(this.pressure, this.enthalpy);
    this.saturatedHumidity = (vapor * 0.622 / (this.pressure - vapor)) * 1000;
    this.updateDensity(dryBulb, this.humidityRatio);
  }
}

function near15Grid(interval: number): number {
  let best = -30;
  let bestDistance = 100;
  for (let value = -30; value < 65; value += interval) {
    const distance = Math.abs(value + 15);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = value;
    }
  }
  return best;
}

function polar(origin: Point3, angle: number, distance: number): Point3 {
  return {
    x: origin.x + Math.cos(angle) * distance,
    y: origin.y + Math.sin(angle) * distance,
    z: origin.z,
  };
}

function normalizeAngle(angle: number): number {
  let value = angle % TWO_PI;
  if (value < 0) value += TWO_PI;
  return value;
}

function formatG(value: number): string {
  if (value === 0) return '0';
  const rounded = Number(value.toPrecision(6));
  if (Math.abs(rounded) >= 1e-4 && Math.abs(rounded) < 1e6) return String(rounded);
  return rounded.toExponential(5).replace(/\.?0+e/, 'e').replace(/e\+?/, 'e');
}

function formatPercent(value: number): string {
  return `${Math.round(value)}%`;
}

export function parseIdentity(
  record: VendorRecord,
  reasons: Map<string, number>,
): IdentityData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.identity_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const version = main.readBitShort();
    if (version !== 4) {
      bump(reasons, 'vendor.tch.identity_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.identity_unsupported_version');
      return null;
    }
    const position = readBase14Point3d(main, dataVersion);
    const double1 = stream.nextDouble();
    const ushorts: number[] = [];
    for (let index = 0; index < 8; index += 1) ushorts.push(stream.nextInt());
    const doubles: number[] = [];
    for (let index = 0; index < 4; index += 1) doubles.push(stream.nextDouble());
    const flags: boolean[] = [];
    for (let index = 0; index < 6; index += 1) flags.push(stream.nextInt() !== 0);
    const label = stream.nextPlain();
    const scaleFactor = version > 3 ? stream.nextDouble() : 1;
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.identity_layout');
      return null;
    }
    if (![double1, scaleFactor, ...doubles].every(Number.isFinite) ||
        ![position.x, position.y, position.z].every(value =>
          Number.isFinite(value) && Math.abs(value) <= MAX_POINT) ||
        !ushorts.every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.identity_geometry_invalid');
      return null;
    }
    return {
      version, dataVersion, position, double1, ushorts, doubles,
      flags, label, scaleFactor, scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.identity_layout');
    return null;
  }
}

export function identityPrimitives(
  data: IdentityData,
  reasons: Map<string, number>,
): Primitive[] {
  const pressure = data.double1;
  const scale = data.scaleFactor;
  const intervalD = data.doubles[0];
  const intervalHr = data.doubles[1];
  const intervalE = data.doubles[2];
  const intervalRh = data.doubles[3];
  if (!(pressure > 0) || !(scale > 0) ||
      ![intervalD, intervalHr, intervalE, intervalRh].every(value => value > 0)) {
    bump(reasons, 'vendor.tch.identity_parameters_pending');
    return [];
  }
  const position = data.position;
  const x0 = position.x + 1500;
  const xRight = x0 + 21000;
  const y0 = position.y + 1500;
  const yTop = y0 + 19000;
  const primitives: Primitive[] = [];
  const mapPoint = (x: number, y: number, z = 0): Point3 => ({
    x: position.x + (x - position.x) * scale,
    y: position.y + (y - position.y) * scale,
    z: position.z + (z - position.z) * scale,
  });
  const rawPoint = (x: number, y: number, z = 0): Point3 => mapPoint(x, y, z);
  const addLine = (from: Point3, to: Point3): void => {
    primitives.push({ kind: 0, points: [from, to] });
  };
  const addPolyline = (points: Point3[]): void => {
    primitives.push({ kind: 0, points });
  };
  const addText = (
    text: string,
    x: number,
    y: number,
    height: number,
    rotation: number,
    attachment: number,
  ): void => {
    primitives.push({
      kind: 4,
      origin: rawPoint(x, y),
      height: height * 100 * scale,
      rotation: normalizeAngle(rotation),
      wrapWidth: 0,
      attachment,
      text,
    });
  };
  const addArc = (
    cx: number,
    cy: number,
    radius: number,
    startAngle: number,
    endAngle: number,
  ): void => {
    const center = rawPoint(cx, cy);
    let sweep = endAngle - startAngle;
    if (sweep < 0) sweep += TWO_PI;
    primitives.push({
      kind: 2,
      cx: center.x,
      cy: center.y,
      cz: center.z,
      radius: radius * scale,
      startAngle: normalizeAngle(startAngle),
      sweep,
    });
  };
  const addCircle = (cx: number, cy: number, radius: number): void => {
    const center = rawPoint(cx, cy);
    primitives.push({ kind: 3, cx: center.x, cy: center.y, cz: center.z, radius: radius * scale });
  };
  const getPoint = (air: AirState): Point3 => {
    const humidity = air.humidityRatio * 5 * 100;
    const x = humidity + position.x + 1500;
    const baseY = position.y + 1500 - (-6000);
    const y = (200 / 1.01) * air.enthalpy + baseY - humidity;
    return mapPoint(x, y, 0);
  };
  const [flagFrame, flagD, flagHr, flagRh, flagE, flagHw] = data.flags;
  const xRightRaw = rawPoint(xRight, yTop).x;
  const yTopRaw = rawPoint(x0, yTop).y;
  const y0Raw = rawPoint(x0, y0).y;
  const x0Raw = rawPoint(x0, y0).x;

  if (flagFrame) {
    const first = { x: position.x, y: position.y, z: position.z };
    primitives.push({
      kind: 0,
      points: [
        first,
        rawPoint(position.x, position.y + 24250, 0),
        rawPoint(position.x + 24000, position.y + 24250, 0),
        rawPoint(position.x + 24000, position.y, 0),
        first,
      ],
    });
  }

  // Saturation (100% RH) curve.
  {
    const points: Point3[] = [];
    let humidity = 0.01;
    for (;;) {
      const air = new AirState(pressure);
      air.setHumidityRh(humidity, 1.0);
      if (air.dryBulb < -30) {
        air.setDryBulbRh(-30, 1.0);
        humidity = air.humidityRatio;
      }
      if (air.humidityRatio > 42) air.setHumidityRh(42, 1.0);
      points.push(getPoint(air));
      humidity += humidity >= 8.0 ? 4.0 : 0.5;
      if (!(humidity < 46)) break;
    }
    addPolyline(points);
  }

  // Constant humidity-ratio vertical lines and top labels.
  if (flagHr) {
    let humidity = 0;
    for (;;) {
      let bottom: Point3;
      if (humidity < 0.01) {
        bottom = rawPoint(x0, y0);
      } else {
        const air = new AirState(pressure);
        air.setHumidityRh(humidity, 1.0);
        bottom = getPoint(air);
        if (bottom.y < y0Raw) bottom.y = y0Raw;
      }
      const topAir = new AirState(pressure);
      topAir.setDryBulbHumidity(65, humidity);
      const top = getPoint(topAir);
      if (top.y > yTopRaw) top.y = yTopRaw;
      addLine(bottom, top);
      if (Math.trunc(humidity) === Math.trunc(Math.trunc(humidity) / 5) * 5) {
        addText(formatG(humidity), top.x, top.y + 240 * scale, 3, 0, 5);
      }
      humidity += intervalHr;
      if (42 <= humidity) {
        const finalAir = new AirState(pressure);
        finalAir.setDryBulbHumidity(65, 42);
        const finalTop = getPoint(finalAir);
        if (finalTop.y > yTopRaw) finalTop.y = yTopRaw;
        const bottomAir = new AirState(pressure);
        bottomAir.setHumidityRh(42, 1.0);
        const finalBottom = getPoint(bottomAir);
        if (finalBottom.y < y0Raw) finalBottom.y = y0Raw;
        addLine(finalBottom, finalTop);
        addText(formatG(42), finalTop.x, finalTop.y + 240 * scale, 3, 0, 5);
        break;
      }
    }
  }

  // Isothermal lines (dry-bulb temperature) and left labels.
  if (flagD) {
    let dryBulb = -30;
    while (dryBulb < 65) {
      const air = new AirState(pressure);
      air.setDryBulbHumidity(dryBulb, 0.0);
      const start = getPoint(air);
      air.setDryBulbRh(dryBulb, 1.0);
      let end = getPoint(air);
      if (end.x > xRightRaw) {
        air.setDryBulbHumidity(dryBulb, 42);
        end = getPoint(air);
      }
      if (end.y >= yTopRaw && end.y !== yTopRaw) {
        const ratio = (yTopRaw - start.y) / (end.y - start.y);
        const intersectionX = start.x + (end.x - start.x) * ratio;
        if (intersectionX >= x0Raw && intersectionX <= xRightRaw) {
          end = { ...end, x: intersectionX, y: yTopRaw };
        }
      }
      addLine(start, end);
      if (Math.trunc(dryBulb) === Math.trunc(Math.trunc(dryBulb) / 5) * 5) {
        addText(formatG(dryBulb), start.x - 90 * scale, start.y, 3, 0, 6);
      }
      dryBulb += intervalD;
    }
    const air = new AirState(pressure);
    air.setDryBulbHumidity(65, 0.0);
    const start = getPoint(air);
    air.setDryBulbRh(65, 1.0);
    const end = getPoint(air);
    if (end.x > xRightRaw) end.x = xRightRaw;
    if (end.y > yTopRaw) end.y = yTopRaw;
    addLine(start, end);
    addText(formatG(65), start.x - 90 * scale, start.y, 3, 0, 6);
  }

  // Relative-humidity curves and inline percentage labels.
  if (flagRh) {
    const near = near15Grid(intervalD);
    let percent = 100 - intervalRh;
    while (percent > 0) {
      const rh = percent * 0.01;
      const points: Point3[] = [];
      let humidity = 0.01;
      let labeled = false;
      for (;;) {
        const air = new AirState(pressure);
        air.setHumidityRh(humidity, rh);
        if (air.dryBulb < near) {
          air.setDryBulbRh(near, rh);
          humidity = air.humidityRatio;
        }
        if (air.humidityRatio > 42) air.setHumidityRh(42, rh);
        let point = getPoint(air);
        if (point.y > yTopRaw && points.length > 0) {
          const previous = points[points.length - 1];
          const ratio = (yTopRaw - previous.y) / (point.y - previous.y);
          point = {
            ...point,
            x: previous.x + (point.x - previous.x) * ratio,
            y: yTopRaw,
          };
        }
        if (!labeled) {
          const enthalpy = air.enthalpy;
          const belowTop = point.y < yTopRaw;
          let drawLabel = false;
          if (percent === 10) drawLabel = 70 < enthalpy && enthalpy < 80 && belowTop;
          else if (percent === 20 || percent === 90) {
            drawLabel = 90 <= enthalpy && enthalpy < 100 && belowTop;
          } else if (percent === 30) {
            drawLabel = 110 <= enthalpy && enthalpy < 120 && belowTop;
          } else if (percent === 40) {
            drawLabel = 120 <= enthalpy && enthalpy < 125 && belowTop;
          } else if (percent === 50 || percent === 80) {
            drawLabel = 128 <= enthalpy && enthalpy < 133 && belowTop;
          } else if (percent === 60) {
            drawLabel = 135 <= enthalpy && enthalpy < 142 && belowTop;
          } else if (percent === 70) {
            drawLabel = 143 <= enthalpy && enthalpy < 150 && belowTop;
          }
          if (drawLabel) {
            addText(formatPercent(percent), point.x, point.y, 3, 0, 5);
            labeled = true;
          }
        }
        points.push(point);
        humidity += humidity >= 8.0 ? 4.0 : 0.5;
        if (!(humidity < 46)) break;
      }
      addPolyline(points);
      percent -= intervalRh;
    }
  }

  // Enthalpy lines and diagonal labels.
  if (flagE) {
    const probe = new AirState(pressure);
    probe.setDryBulbHumidity(-30, 0.0);
    const startEnthalpy = Math.trunc(probe.enthalpy);
    probe.setDryBulbHumidity(65, 42.0);
    const endEnthalpy = probe.enthalpy;
    for (let enthalpy = startEnthalpy; enthalpy <= endEnthalpy; enthalpy += intervalE) {
      const air = new AirState(pressure);
      air.setEnthalpyHumidity(enthalpy, 0.0);
      let start = getPoint(air);
      air.setRhEnthalpy(1.0, enthalpy);
      if (42 < air.humidityRatio) air.setEnthalpyHumidity(enthalpy, 42);
      if (air.dryBulb < -30) air.setDryBulbEnthalpy(-30, enthalpy);
      const end = getPoint(air);
      if (air.dryBulb <= 65) {
        if ((start.y - yTopRaw) * (end.y - yTopRaw) <= 0 && start.y !== end.y) {
          const ratio = (yTopRaw - start.y) / (end.y - start.y);
          if (ratio >= 0 && ratio <= 1) {
            const intersectionX = start.x + (end.x - start.x) * ratio;
            if (intersectionX >= x0Raw && intersectionX <= xRightRaw) {
              start = { x: intersectionX, y: yTopRaw, z: start.z };
            }
          }
        }
        if (start.y <= yTopRaw || end.y <= yTopRaw) {
          addLine(start, end);
          if (Math.trunc(enthalpy) === Math.trunc(Math.trunc(enthalpy) / 10) * 10) {
            addText(formatG(enthalpy), end.x + 180 * scale, end.y - 180 * scale, 3, Math.PI / 4, 2);
          }
          if (enthalpy === 20) {
            addText('比 焓 h,kJ/kg', end.x + 540 * scale, end.y - 540 * scale, 3, Math.PI / 4, 2);
          }
        }
      }
    }
  }

  // Title block texts.
  addText('湿空气焓湿图', (x0 + xRight) / 2, y0 + 750, 6, 0, 8);
  addText(`大气压力:${Math.round(pressure)}Pa`, (x0 + xRight) / 2, y0 + 750 - 600, 3.6, 0, 8);
  {
    const origin = polar({ x: (x0 + xRight) / 2, y: yTop + 3, z: 0 }, HALF_PI, 600);
    addText('含  湿  量 d,  g/kg 干空气', origin.x, origin.y, 3.6, 0, 8);
  }
  {
    const origin = polar({ x: x0, y: (yTop + y0) / 2, z: 0 }, Math.PI, 750);
    addText('温  度 t,  ℃', origin.x, origin.y, 3.6, HALF_PI, 8);
  }

  // Water-vapour pressure top scales.
  {
    const topLeft = polar({ x: x0, y: yTop, z: 0 }, HALF_PI, 2100);
    const topRight = polar({ x: xRight, y: yTop, z: 0 }, HALF_PI, 2100);
    addLine(topLeft, topRight);
    const mid = polar(topLeft, 0, 10500);
    const label = polar(mid, HALF_PI, 1000);
    addText('水 蒸 气 分 压 力', label.x, label.y, 3, 0, 5);
    addLine(topRight, polar(topRight, HALF_PI, 300));
    addLine(topRight, polar(topRight, NEG_HALF_PI, 300));
    addLine(topLeft, polar(topLeft, NEG_HALF_PI, 300));
    for (let index = 0; index < 1000; index += 5) {
      const air = new AirState(pressure);
      air.setDryBulbVaporPressure(0.0, index * 10);
      if (air.humidityRatio > 42) break;
      const base = polar(topLeft, 0, air.humidityRatio * 5 * 100);
      if (index % 10 === 0) {
        const tip = polar(base, HALF_PI, 300);
        addLine(base, tip);
        if (index % 50 === 0) {
          const textPoint = polar(tip, HALF_PI, 150);
          addText(String(Math.trunc(index / 10)), textPoint.x, textPoint.y, 3, 0, 5);
        }
        if (index === 20) {
          const textPoint = polar(tip, HALF_PI, 450);
          addText('100Pa', textPoint.x, textPoint.y, 3, 0, 5);
        }
      } else if (index % 5 === 0) {
        addLine(base, polar(base, HALF_PI, 150));
      }
    }
    for (let index = 0; index < 1000; index += 5) {
      const air = new AirState(pressure);
      air.setDryBulbVaporPressure(0.0, (index / 10) * 133.322);
      if (air.humidityRatio > 42) break;
      const base = polar(topLeft, 0, air.humidityRatio * 5 * 100);
      if (index % 10 === 0) {
        const tip = polar(base, NEG_HALF_PI, 300);
        addLine(base, tip);
        if (index % 50 === 0) {
          const textPoint = polar(tip, NEG_HALF_PI, 300);
          addText(String(Math.trunc(index / 10)), textPoint.x, textPoint.y, 3, 0, 5);
        }
        if (index === 20) {
          const textPoint = polar(tip, NEG_HALF_PI, 450);
          addText('mmHg', textPoint.x, textPoint.y, 3, 0, 5);
        }
      } else if (index % 5 === 0) {
        addLine(base, polar(base, NEG_HALF_PI, 150));
      }
    }
  }

  // Heat-moisture ratio protractor, enthalpy scale and auxiliary labels.
  if (flagHw) {
    const center = { x: xRight - 3150, y: y0 + 3800, z: 0 };
    const reference = { x: x0, y: y0 + 6000, z: 0 };
    addArc(center.x, center.y, 3420, NEG_HALF_PI, HALF_PI);
    addArc(center.x, center.y, 3230, NEG_HALF_PI, HALF_PI);
    addLine(polar(center, NEG_HALF_PI, 3230), polar(center, HALF_PI, 3230));
    addCircle(center.x, center.y, 150);
    addArc(center.x, center.y, 180, NEG_HALF_PI, HALF_PI);
    addLine(polar(center, 0, 195), polar(center, Math.PI, 195));
    {
      const label = polar(center, Math.PI, 300);
      addText('热湿比ε', label.x, label.y, 3, HALF_PI, 8);
    }
    for (let step = -100; step <= 100; step += 1) {
      const value = step * 100;
      const air = new AirState(pressure);
      air.setEnthalpyHumidity(value * 0.001, 1.0);
      const point = getPoint(air);
      const angle = normalizeAngle(Math.atan2(point.y - reference.y, point.x - reference.x));
      if (Math.trunc(step / 10) === step / 10) {
        const outer = polar(center, angle, 3420);
        const inner = polar(outer, angle, 150);
        addLine(outer, inner);
        if (!(((step + 99) >>> 0) < 0x31)) {
          addText(String(value), inner.x, inner.y, 0.9, angle, 4);
        }
      } else {
        const outer = polar(center, angle, 3420);
        addLine(outer, polar(outer, angle, 75));
      }
    }
    {
      const upperOuter = polar(center, HALF_PI, 3420);
      const upperInner = polar(upperOuter, HALF_PI, 150);
      addLine(upperOuter, upperInner);
      addText(' ∞', upperInner.x, upperInner.y, 3, HALF_PI, 4);
      const lowerOuter = polar(center, NEG_HALF_PI, 3420);
      const lowerInner = polar(lowerOuter, NEG_HALF_PI, 150);
      addLine(lowerOuter, lowerInner);
      let point = polar(center, HALF_PI, 3495);
      point = polar(point, Math.PI, 75);
      addText('kJ/kg', point.x, point.y, 0.9, 0, 6);
      point = polar(center, HALF_PI, 3155);
      point = polar(point, Math.PI, 75);
      addText('kcal/kg', point.x, point.y, 0.9, 0, 6);
      addText(' -∞', lowerInner.x, lowerInner.y, 3, NEG_HALF_PI, 4);
    }
    for (let step = -25; step <= 25; step += 1) {
      const air = new AirState(pressure);
      air.setEnthalpyHumidity(step * 100 * 0.001 * 4.1868, 1.0);
      const point = getPoint(air);
      const angle = normalizeAngle(Math.atan2(point.y - reference.y, point.x - reference.x));
      const outer = polar(center, angle, 3230);
      if (step === 0) {
        addLine(center, polar(center, angle, 2930));
      }
      if (Math.trunc(step / 5) === step / 5) {
        const inner = polar(outer, angle + Math.PI, 150);
        addLine(outer, inner);
        if (step !== -20) addText(String(step * 100), inner.x, inner.y, 0.9, angle, 6);
      } else {
        addLine(outer, polar(outer, angle + Math.PI, 75));
      }
    }
  }
  return primitives;
}
