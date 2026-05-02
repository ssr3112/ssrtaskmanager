const { body } = require('express-validator');

const createTaskValidators = [
  body('title')
    .trim().notEmpty().withMessage('Task title is required')
    .isLength({ min: 2, max: 200 }).withMessage('Title must be 2–200 characters'),
  body('description').optional().trim().isLength({ max: 2000 }),
  body('assignees')
    .optional().isArray().withMessage('assignees must be an array')
    .custom((arr) => arr.every((id) => /^[a-f\d]{24}$/i.test(id)))
    .withMessage('Each assignee must be a valid MongoDB ID'),
  body('priority').optional().isIn(['low','medium','high','critical']),
  body('status').optional().isIn(['todo','in-progress','review','done']),
  body('dueDate').optional().isISO8601().withMessage('Invalid date'),
  body('tags').optional().isArray(),
];

const updateTaskValidators = [
  body('title').optional().trim().isLength({ min: 2, max: 200 }),
  body('description').optional().trim().isLength({ max: 2000 }),
  body('assignees')
    .optional().isArray()
    .custom((arr) => arr.every((id) => /^[a-f\d]{24}$/i.test(id)))
    .withMessage('Each assignee must be a valid MongoDB ID'),
  body('priority').optional().isIn(['low','medium','high','critical']),
  body('status').optional().isIn(['todo','in-progress','review','done']),
  body('dueDate').optional({ nullable: true }).isISO8601(),
];

const addCommentValidators = [
  body('text').trim().notEmpty().withMessage('Comment text is required')
    .isLength({ max: 1000 }),
];

module.exports = { createTaskValidators, updateTaskValidators, addCommentValidators };
