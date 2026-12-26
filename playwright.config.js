export default {
  testDir: 'test',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: 'http://localhost:4173', channel: 'chrome' },
  webServer: { command: 'npm start', url: 'http://localhost:4173', stderr: 'ignore', reuseExistingServer: !process.env.CI },
};
