export const helpContent: Record<string, { name: string; paragraphs: string[] }> = {
  auth: {
    name: 'signing in',
    paragraphs: [
      'Accounts are created by invitation from a project Admin. There is no public sign-up.',
      'Invitation links work for 72 hours. Password reset links work for 60 minutes and only once.',
      'Passwords need at least 12 characters, with at least one letter and one number.',
      'After 5 failed attempts in a row, sign-in pauses for 15 minutes.',
    ],
  },
  dashboard: {
    name: 'dashboard',
    paragraphs: [
      'Work over time compares items added each day with unfinished items at the end of each day, over the last 14 days. Tap the chart or use the arrow keys to inspect a date. Due today and overdue counts cover your current assignments.',
      'Assigned to you lists every open or in-progress item where you are the assignee, across all your projects. Overdue items come first and carry a black and gold stripe.',
      'Status always shows as a color, an icon, and a word: red circle for Open, orange half circle for In progress, green check for Completed.',
      "Your role can be different on each project. It's shown on every project tile.",
      'Tap a project to open its drawings and punch items. Tap an item to go straight to it.',
      'The bell shows updates about items you created or are assigned to.',
    ],
  },
  'My items': {
    name: 'my items',
    paragraphs: ['Every item assigned to you, across all projects, will be listed here.'],
  },
  'New project': {
    name: 'new project',
    paragraphs: ['Project setup will be added in a later sprint.'],
  },
  Project: {
    name: 'project',
    paragraphs: ['Drawings and punch items for this project will appear here.'],
  },
  'Punch item': {
    name: 'punch item',
    paragraphs: ['Item details, photos, comments, and history will appear here.'],
  },
  Settings: {
    name: 'settings',
    paragraphs: [
      'My Profile previews account details and a local profile photo. Profile updates are not saved until server support is available. Email is read-only.',
      'Security validates password requirements. Use the password reset link to reset your password, or Log Out to end this browser session.',
      'Notification switches are temporary previews and do not affect delivery yet.',
      'Appearance applies immediately across PunchList and is remembered on this device. System Default follows your device theme.',
    ],
  },
};
