import { useState } from "react";
import { cn } from "@/lib/utils";

type PhotoRecipe = {
  title: string;
  emoji: string;
  image_url?: string | null;
};

/** A photo is shown only when it is this recipe's own picture; otherwise a calm illustrated tile. */
export function RecipePhoto({
  recipe,
  className,
  imageClassName,
  eager = false,
}: {
  recipe: PhotoRecipe;
  className?: string;
  imageClassName?: string;
  eager?: boolean;
}) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const source = recipe.image_url?.trim() || "";

  return (
    <div className={cn("recipe-photo relative overflow-hidden bg-secondary", className)}>
      {!source || failedSource === source ? (
        <div className="grid h-full min-h-20 w-full place-items-center bg-linear-to-br from-butter/55 via-secondary to-butter/25 text-5xl" aria-hidden>
          {recipe.emoji}
        </div>
      ) : (
        <img
          src={source}
          alt={recipe.title}
          className={cn("h-full w-full object-cover", imageClassName)}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailedSource(source)}
        />
      )}
    </div>
  );
}
