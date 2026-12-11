"use client";

import { useState } from "react";
import {
  ResponseType,
  type ApplicationQuestionTemplate,
} from "@/features/events/types";

const isChoiceType = (response: ResponseType) =>
  response === ResponseType.checkbox ||
  response === ResponseType.multiple_choice ||
  response === ResponseType.dropdown;

const createQuestion = (
  response: ResponseType
): ApplicationQuestionTemplate => ({
  clientKey: crypto.randomUUID(),
  question: "",
  description: "",
  response,
  is_required: false,
  max_char_limit: "",
  response_options: isChoiceType(response) ? [""] : [],
});

export function useApplicationQuestions(
  resetSuccessMessage: () => void,
  initial: ApplicationQuestionTemplate[] = []
) {
  const [applicationTemplate, setApplicationTemplate] =
    useState<ApplicationQuestionTemplate[]>(initial);
  const [questionErrors, setQuestionErrors] = useState<Record<number, string>>(
    {}
  );

  const clearError = (index: number) =>
    setQuestionErrors((current) => {
      const next = { ...current };
      delete next[index];
      return next;
    });

  const updateApplicationQuestion = (
    index: number,
    field: keyof ApplicationQuestionTemplate,
    value: string | ResponseType | number | boolean | string[] | null
  ) => {
    resetSuccessMessage();
    if (
      field === "question" ||
      field === "description" ||
      field === "max_char_limit" ||
      field === "response_options"
    )
      clearError(index);
    setApplicationTemplate((current) =>
      current.map((question, itemIndex) =>
        itemIndex === index
          ? {
              ...question,
              [field]:
                field === "max_char_limit"
                  ? value === ""
                    ? ""
                    : Number(value)
                  : field === "response_options"
                    ? (value as string[])
                    : value,
            }
          : question
      )
    );
  };

  const addResponseOption = (index: number) => {
    resetSuccessMessage();
    setApplicationTemplate((current) =>
      current.map((question, itemIndex) =>
        itemIndex === index
          ? {
              ...question,
              response_options: [...(question.response_options || []), ""],
            }
          : question
      )
    );
  };

  const updateResponseOption = (
    questionIndex: number,
    optionIndex: number,
    value: string
  ) => {
    resetSuccessMessage();
    setApplicationTemplate((current) =>
      current.map((question, itemIndex) =>
        itemIndex === questionIndex
          ? {
              ...question,
              response_options: (question.response_options || []).map(
                (option, index) => (index === optionIndex ? value : option)
              ),
            }
          : question
      )
    );
  };

  const removeResponseOption = (questionIndex: number, optionIndex: number) => {
    resetSuccessMessage();
    setApplicationTemplate((current) =>
      current.map((question, itemIndex) =>
        itemIndex === questionIndex
          ? {
              ...question,
              response_options: (question.response_options || []).filter(
                (_, index) => index !== optionIndex
              ),
            }
          : question
      )
    );
  };

  const addApplicationQuestion = (response: ResponseType) => {
    resetSuccessMessage();
    setQuestionErrors({});
    setApplicationTemplate((current) => [...current, createQuestion(response)]);
  };

  const removeApplicationQuestion = (index: number) => {
    resetSuccessMessage();
    setQuestionErrors({});
    setApplicationTemplate((current) =>
      current.filter((_, itemIndex) => itemIndex !== index)
    );
  };

  const moveApplicationQuestion = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= applicationTemplate.length) return;
    resetSuccessMessage();
    setQuestionErrors({});
    setApplicationTemplate(current => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  return {
    applicationTemplate,
    setApplicationTemplate,
    questionErrors,
    setQuestionErrors,
    updateApplicationQuestion,
    addResponseOption,
    updateResponseOption,
    removeResponseOption,
    addApplicationQuestion,
    removeApplicationQuestion,
    moveApplicationQuestion,
  };
}
