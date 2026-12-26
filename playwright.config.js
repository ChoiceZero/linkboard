export default {
  testDir: 'test',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: 'http://localhost:4173', channel: 'chrome' },
  // The desktop test needs no server.
  webServer: process.env.DESKTOP_ONLY
    ? undefined
    : { command: 'npm start', url: 'http://localhost:4173', stderr: 'ignore', reuseExistingServer: !process.env.CI },
};
