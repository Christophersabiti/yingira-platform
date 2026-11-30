import jsQR from 'jsqr';
import JSZip from 'jszip';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
const f = JSON.parse(readFileSync('.local/fixture.json', 'utf8'));
test('Admin imports XLSX guests, reviews duplicates, publishes a photo design and downloads cards', async ({
  page,
  request,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(f.ownerEmail);
  await page.getByLabel('Password', { exact: true }).fill(f.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/dashboard');
  await page.goto(`/events/${f.eventId}/guests`);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Guests');
  sheet.addRow(['Name', 'Phone', 'People', 'Category']);
  sheet.addRow(['Import Family', '', 2, 'Family']);
  sheet.addRow(['Import Family', '', 2, 'Family']);
  sheet.addRow(['Bad Capacity', '', 0, 'Friends']);
  await page.getByLabel('Guest spreadsheet').setInputFiles({
    name: 'guests.xlsx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
  });
  await expect(
    page.getByRole('heading', { name: 'Match your columns' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Review guests', exact: true })
    .click();
  await expect(
    page.getByText('Possible duplicate', { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Include row 3')).not.toBeChecked();
  await expect(page.getByLabel('Include row 4')).toBeDisabled();
  await page
    .getByRole('button', { name: 'Confirm import of 1 invitations' })
    .click();
  await expect(page.getByText(/Import complete: 1 created/)).toBeVisible();
  await page.getByLabel('Search guests').fill('Import Family');
  await expect(
    page.getByRole('cell', { name: 'Import Family', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Edit guest' })
    .getByLabel('Table / directions')
    .fill('Table 9');
  await page.getByRole('button', { name: 'Save guest', exact: true }).click();
  await expect(
    page.getByText('Guest updated.', { exact: false }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Card & downloads' }).click();
  await expect(
    page.getByRole('heading', { name: 'Make it yours.' }),
  ).toBeVisible();
  await page.getByLabel('Bride / second host').fill('Amina');
  await page.getByLabel('Groom / first host').fill('Daniel');
  const image = await sharp({
    create: { width: 1200, height: 1500, channels: 3, background: '#789080' },
  })
    .png()
    .toBuffer();
  await page.getByLabel('Couple photo or artwork').setInputFiles({
    name: 'couple.png',
    mimeType: 'image/png',
    buffer: image,
  });
  // The hosts' photo appears on the shared online invitation (inside its
  // envelope); the printable card has been photo-free since its redesign.
  const cover = page.locator('.experience-preview-frame summary.inv-cover');
  if (await cover.count()) await cover.click();
  await expect(
    page.getByRole('img', {
      name: 'Photograph chosen by the hosts',
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Printable card', exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText('Draft saved', {
    timeout: 20000,
  });
  page.once('dialog', (d) => d.accept());
  await page
    .getByRole('button', { name: 'Publish design', exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText('Published.');
  await page.getByRole('button', { name: /A & B Botanical/ }).click();
  await page.setViewportSize({ width: 900, height: 1000 });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG', exact: true }).click();
  const downloaded = await download;
  await downloaded.saveAs('.local/invitation-export-fixed.png');
  const path = await downloaded.path();
  // Printable cards export at print size: 14 cm wide, 500 CSS px × 3.31.
  const printWidth = Math.round(500 * 3.31);
  const pixels = await sharp(path!)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(pixels.info.width).toBe(printWidth);
  const middle = Math.floor(pixels.info.height / 2);
  const left = middle * pixels.info.width * 4;
  const right = (middle * pixels.info.width + pixels.info.width - 1) * 4;
  expect([...pixels.data.subarray(left, left + 4)]).toEqual([
    ...pixels.data.subarray(right, right + 4),
  ]);
  expect(pixels.data[left + 3]).toBe(255);
  const decoded = jsQR(
    new Uint8ClampedArray(pixels.data),
    pixels.info.width,
    pixels.info.height,
  );
  expect(decoded?.data).toMatch(
    /^http:\/\/localhost:3000\/i\/[A-Za-z0-9_-]{43}$/,
  );
  // The QR sits in the entrance-pass block (not centred since the printable
  // redesign); guard against clipped exports by keeping it fully on the card.
  const { topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner } =
    decoded!.location;
  for (const p of [
    topLeftCorner,
    topRightCorner,
    bottomLeftCorner,
    bottomRightCorner,
  ]) {
    expect(p.x).toBeGreaterThan(0);
    expect(p.x).toBeLessThan(pixels.info.width);
    expect(p.y).toBeGreaterThan(0);
    expect(p.y).toBeLessThan(pixels.info.height);
  }
  expect(downloaded.suggestedFilename()).toMatch(/Import-Family.*\.png/);
  await expect(page.getByRole('status')).toContainText('Downloaded.');
  const pdf = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download 14 × 18.21 cm PDF' })
    .click();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
  await page.getByLabel('Find guests for download').fill('Import Family');
  await page
    .getByRole('button', { name: 'Select matching guests', exact: true })
    .click();
  await page.getByLabel('Find guests for download').fill('');
  const eligible = page.locator(
    '.bulk-guest-option input:not(:disabled):not(:checked)',
  );
  await eligible.first().check();
  const bulk = page.waitForEvent('download');
  await page
    .getByRole('button', {
      name: 'Download selected invitations (ZIP)',
      exact: true,
    })
    .click();
  const archive = await bulk;
  const zip = await JSZip.loadAsync(readFileSync((await archive.path())!));
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  expect(entries).toHaveLength(2);
  const qrValues = [];
  for (const entry of entries) {
    expect(entry.name).toMatch(/\.png$/);
    const raw = await sharp(await entry.async('nodebuffer'))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(raw.info.width).toBe(printWidth);
    const code = jsQR(
      new Uint8ClampedArray(raw.data),
      raw.info.width,
      raw.info.height,
    );
    expect(code?.data).toMatch(
      /^http:\/\/localhost:3000\/i\/[A-Za-z0-9_-]{43}$/,
    );
    qrValues.push(code!.data);
  }
  expect(new Set(qrValues).size).toBe(2);
  expect(qrValues).toContain(decoded!.data);
  await page.getByLabel('Bulk download format').selectOption('pdf');
  const bulkPdf = page.waitForEvent('download');
  await page
    .getByRole('button', {
      name: 'Download selected invitations (ZIP)',
      exact: true,
    })
    .click();
  const pdfArchive = await bulkPdf;
  const pdfZip = await JSZip.loadAsync(
    readFileSync((await pdfArchive.path())!),
  );
  const pdfEntries = Object.values(pdfZip.files).filter((entry) => !entry.dir);
  expect(pdfEntries).toHaveLength(2);
  for (const entry of pdfEntries) {
    expect(entry.name).toMatch(/\.pdf$/);
    expect((await entry.async('nodebuffer')).subarray(0, 4).toString()).toBe(
      '%PDF',
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG', exact: true }).click();
  const mobileImage = await mobileDownload;
  const mobileMeta = await sharp((await mobileImage.path())!).metadata();
  expect(mobileMeta.width).toBe(printWidth);
  expect(mobileMeta.height).toBe(pixels.info.height);
  await page.screenshot({ path: '.local/studio-desktop.png', fullPage: true });
  await page.goto(`/i/${f.token}`);
  await page.locator('summary.inv-cover').click();
  await page.locator('.inv-names').scrollIntoViewIfNeeded();
  await expect(
    page.getByRole('heading', { name: /Daniel.*Amina/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', {
      name: 'Photograph chosen by the hosts',
      exact: true,
    }),
  ).toBeVisible();
  const imageSrc = await page
    .getByRole('img', { name: 'Photograph chosen by the hosts', exact: true })
    .getAttribute('src');
  const privateUrl = new URL(imageSrc!, 'http://localhost:3000');
  expect((await request.get(privateUrl.toString())).status()).toBe(200);
  privateUrl.searchParams.delete('token');
  expect((await request.get(privateUrl.toString())).status()).toBe(404);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: '.local/studio-guest-mobile.png',
    fullPage: true,
  });
});
