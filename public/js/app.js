(function () {
  // ---- Theme and language preferences ----
  var savedTheme = localStorage.getItem("wasafi-theme");
  var theme = savedTheme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = theme;

  document.querySelectorAll("form[data-confirm]").forEach(function (form) {
    form.addEventListener("submit", function (event) {
      if (!window.confirm(form.dataset.confirm || "Are you sure?")) event.preventDefault();
    });
  });

  var adminSections = Array.from(document.querySelectorAll("details[data-admin-accordion]"));
  if (adminSections.length) {
    var adminMain = document.querySelector("[data-admin-focus-section]");
    var sectionId = window.location.hash.slice(1) || adminMain?.dataset.adminFocusSection || "";
    var targetSection = adminSections.find(function (section) { return section.id === sectionId; });
    if (targetSection) {
      targetSection.open = true;
      window.requestAnimationFrame(function () {
        targetSection.scrollIntoView({ block: "start" });
      });
    }
  }

  // ---- Verify smartphone IMEIs against the server-side TAC catalog ----
  var productCategory = document.getElementById("product-category");
  var phoneSection = document.querySelector("[data-phone-imei-section]");
  var laptopSection = document.querySelector("[data-laptop-model-section]");
  var laptopModelSearch = document.getElementById("laptop-model-search");
  var laptopModelIdInput = document.getElementById("laptop-model-id");
  var laptopSuggestions = document.getElementById("laptop-model-suggestions");
  var laptopLookupStatus = document.querySelector("[data-laptop-lookup-status]");
  var laptopSpecs = document.querySelector("[data-laptop-specs]");
  var laptopSpecsValue = document.querySelector("[data-laptop-specs-value]");
  if (productCategory && phoneSection && laptopSection) {
    var imeiInput = document.getElementById("product-imei");
    var phoneLookupButton = document.querySelector("[data-phone-lookup]");
    var phoneLookupStatus = document.querySelector("[data-phone-lookup-status]");
    var phoneSpecs = document.querySelector("[data-phone-specs]");
    var phoneSpecsValue = document.querySelector("[data-phone-specs-value]");
    var productTitle = document.getElementById("product-title");
    var productTitleLabel = document.querySelector("[data-product-title-label]");
    var productPhotoInput = document.getElementById("product-images");
    var phonePhotoNote = document.querySelector("[data-phone-photo-note]");
    var productSubmit = document.querySelector("[data-product-submit]");
    var productDescription = document.getElementById("product-description");
    var productDescriptionLabel = document.querySelector("[data-product-description-label]");
    var smartphoneCategoryId = productCategory.dataset.smartphoneCategory;
    var laptopCategoryId = productCategory.dataset.laptopCategory;
    var phoneVerified = false;
    var selectedLaptopName = "";
    var laptopSearchTimer = null;
    var laptopSuggestionsRequest = 0;
    var laptopDetailsRequest = 0;
    var laptopActiveSuggestion = -1;
    var laptopSearchControl = document.querySelector(".laptop-search-control");

    function closeLaptopSuggestions() {
      laptopSuggestions.hidden = true;
      laptopModelSearch.setAttribute("aria-expanded", "false");
      laptopModelSearch.removeAttribute("aria-activedescendant");
      laptopActiveSuggestion = -1;
    }

    function openLaptopSuggestions() {
      laptopSuggestions.hidden = false;
      laptopModelSearch.setAttribute("aria-expanded", "true");
    }

    function setActiveLaptopSuggestion(index) {
      var options = Array.from(laptopSuggestions.querySelectorAll('[role="option"]'));
      options.forEach(function (option) {
        option.setAttribute("aria-selected", "false");
      });
      if (!options.length || index < 0) {
        laptopActiveSuggestion = -1;
        laptopModelSearch.removeAttribute("aria-activedescendant");
        return;
      }
      laptopActiveSuggestion = index % options.length;
      var activeOption = options[laptopActiveSuggestion];
      activeOption.setAttribute("aria-selected", "true");
      laptopModelSearch.setAttribute("aria-activedescendant", activeOption.id);
      activeOption.scrollIntoView({ block: "nearest" });
    }

    function renderLaptopSuggestionMessage(message, className) {
      laptopSuggestions.replaceChildren();
      var row = document.createElement("div");
      row.className = "laptop-suggestions-message " + className;
      row.setAttribute("role", "presentation");
      row.textContent = message;
      laptopSuggestions.append(row);
      openLaptopSuggestions();
    }

    function renderLaptopSuggestions(items) {
      laptopSuggestions.replaceChildren();
      items.forEach(function (item, index) {
        var option = document.createElement("div");
        option.className = "laptop-suggestion-option";
        option.id = "laptop-suggestion-" + index;
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", "false");
        option.dataset.modelId = item.id;
        option.dataset.suggestion = item.suggestion;

        var copy = document.createElement("span");
        copy.className = "laptop-suggestion-copy";
        var name = document.createElement("strong");
        name.className = "laptop-suggestion-name";
        name.textContent = item.name;
        var details = document.createElement("span");
        details.className = "laptop-suggestion-details";
        details.textContent = [item.brand, item.sourceLabel].filter(Boolean).join(" · ");
        copy.append(name, details);

        var arrow = document.createElement("span");
        arrow.className = "laptop-suggestion-arrow";
        arrow.setAttribute("aria-hidden", "true");
        arrow.textContent = "›";
        option.append(copy, arrow);
        laptopSuggestions.append(option);
      });
      setActiveLaptopSuggestion(-1);
      openLaptopSuggestions();
    }

    async function selectLaptopSuggestion(option) {
      laptopSuggestionsRequest += 1;
      clearTimeout(laptopSearchTimer);
      closeLaptopSuggestions();
      laptopModelSearch.value = option.dataset.suggestion;
      laptopModelIdInput.value = "";
      laptopDetailsRequest += 1;
      var requestId = laptopDetailsRequest;
      laptopLookupStatus.textContent = "Loading laptop specifications...";
      try {
        var response = await fetch("/dashboard/products/laptop-model/" + encodeURIComponent(option.dataset.modelId), {
          headers: { Accept: "application/json" },
          credentials: "same-origin",
        });
        var result = await response.json();
        if (requestId !== laptopDetailsRequest) return;
        if (!response.ok || !result.found) throw new Error(result.message || "Laptop model not found.");
        laptopModelIdInput.value = result.id;
        selectedLaptopName = result.name;
        productTitle.value = result.name;
        productDescription.value = "";
        laptopSpecsValue.textContent = result.specifications;
        laptopSpecs.hidden = false;
        laptopLookupStatus.textContent = "Laptop specifications loaded. Enter the listing price separately.";
      } catch {
        if (requestId === laptopDetailsRequest) {
          laptopModelIdInput.value = "";
          laptopLookupStatus.textContent = "Could not load laptop specifications. Please choose another suggestion.";
        }
      }
    }

    function syncProductTitleMode() {
      var phoneMode = Boolean(smartphoneCategoryId) && productCategory.value === smartphoneCategoryId;
      var laptopMode = Boolean(laptopCategoryId) && productCategory.value === laptopCategoryId;
      productTitle.readOnly = phoneMode || laptopMode;
      productTitleLabel.textContent = phoneMode
        ? "Detected phone name / model"
        : laptopMode ? "Selected laptop model" : "Product title";
    }

    function setPhoneMode() {
      var phoneMode = Boolean(smartphoneCategoryId) && productCategory.value === smartphoneCategoryId;
      phoneSection.hidden = !phoneMode;
      phonePhotoNote.hidden = !phoneMode;
      imeiInput.required = phoneMode;
      syncProductTitleMode();
      if (!phoneMode) {
        phoneVerified = false;
        productTitle.value = "";
        phoneLookupStatus.textContent = "";
        phoneSpecs.hidden = true;
        phoneSpecsValue.textContent = "";
        productPhotoInput.required = true;
        productSubmit.disabled = false;
      } else {
        if (!phoneVerified) phoneLookupStatus.textContent = "Verify this IMEI to load the phone model.";
        productPhotoInput.required = false;
        productSubmit.disabled = !phoneVerified;
      }
    }

    function clearLaptopSelection() {
      laptopModelIdInput.value = "";
      laptopSpecs.hidden = true;
      laptopSpecsValue.textContent = "";
      if (selectedLaptopName && productTitle.value === selectedLaptopName) productTitle.value = "";
      selectedLaptopName = "";
      laptopLookupStatus.textContent = "";
      laptopModelSearch.value = "";
      laptopSuggestions.replaceChildren();
      closeLaptopSuggestions();
    }

    function setLaptopMode() {
      var laptopMode = Boolean(laptopCategoryId) && productCategory.value === laptopCategoryId;
      laptopSection.hidden = !laptopMode;
      productDescription.required = !laptopMode;
      productDescriptionLabel.textContent = laptopMode ? "Additional listing notes (optional)" : "Description";
      syncProductTitleMode();
      laptopSuggestionsRequest += 1;
      laptopDetailsRequest += 1;
      clearTimeout(laptopSearchTimer);
      if (!laptopMode) clearLaptopSelection();
    }

    laptopModelSearch.addEventListener("input", function () {
      var query = laptopModelSearch.value.trim();
      laptopModelIdInput.value = "";
      laptopSpecs.hidden = true;
      laptopSpecsValue.textContent = "";
      laptopDetailsRequest += 1;
      if (selectedLaptopName && productTitle.value === selectedLaptopName) productTitle.value = "";
      selectedLaptopName = "";
      laptopSuggestionsRequest += 1;
      var requestId = laptopSuggestionsRequest;
      clearTimeout(laptopSearchTimer);
      if (query.length < 2) {
        laptopSuggestions.replaceChildren();
        closeLaptopSuggestions();
        laptopLookupStatus.textContent = query ? "Type at least two characters to search." : "";
        return;
      }
      laptopLookupStatus.textContent = "Searching laptop models...";
      renderLaptopSuggestionMessage("Searching laptop models...", "is-loading");
      laptopSearchTimer = setTimeout(async function () {
        try {
          var response = await fetch("/dashboard/products/laptop-suggestions?q=" + encodeURIComponent(query), {
            headers: { Accept: "application/json" },
            credentials: "same-origin",
          });
          var result = await response.json();
          if (requestId !== laptopSuggestionsRequest) return;
          if (!response.ok) throw new Error(result.message || "Laptop search failed.");
          renderLaptopSuggestions(result.suggestions || []);
          laptopLookupStatus.textContent = (result.suggestions || []).length
            ? "Choose a model from the suggestions."
            : "No laptop models match that search.";
          if (!(result.suggestions || []).length) {
            renderLaptopSuggestionMessage("No models found. Try another brand or model name.", "is-empty");
          }
          if (document.activeElement !== laptopModelSearch) closeLaptopSuggestions();
        } catch {
          if (requestId === laptopSuggestionsRequest) {
            renderLaptopSuggestionMessage("Suggestions are temporarily unavailable.", "is-error");
            if (document.activeElement !== laptopModelSearch) closeLaptopSuggestions();
            laptopLookupStatus.textContent = "Laptop suggestions are unavailable. Please try again.";
          }
        }
      }, 180);
    });

    laptopModelSearch.addEventListener("focus", function () {
      if (laptopModelSearch.value.trim().length >= 2 && laptopSuggestions.childElementCount) {
        openLaptopSuggestions();
      }
    });

    laptopModelSearch.addEventListener("keydown", function (event) {
      var options = laptopSuggestions.querySelectorAll('[role="option"]');
      if (event.key === "ArrowDown" && options.length) {
        event.preventDefault();
        if (laptopSuggestions.hidden) openLaptopSuggestions();
        setActiveLaptopSuggestion(laptopActiveSuggestion + 1);
      } else if (event.key === "ArrowUp" && options.length) {
        event.preventDefault();
        if (laptopSuggestions.hidden) openLaptopSuggestions();
        setActiveLaptopSuggestion(laptopActiveSuggestion < 0 ? options.length - 1 : laptopActiveSuggestion - 1);
      } else if (event.key === "Enter" && !laptopSuggestions.hidden && laptopActiveSuggestion >= 0) {
        event.preventDefault();
        selectLaptopSuggestion(options[laptopActiveSuggestion]);
      } else if (event.key === "Escape" && !laptopSuggestions.hidden) {
        event.preventDefault();
        closeLaptopSuggestions();
      } else if (event.key === "Tab") {
        closeLaptopSuggestions();
      }
    });

    laptopSuggestions.addEventListener("pointermove", function (event) {
      var option = event.target.closest('[role="option"]');
      if (option) setActiveLaptopSuggestion(Array.from(laptopSuggestions.children).indexOf(option));
    });
    laptopSuggestions.addEventListener("mousedown", function (event) {
      if (event.target.closest('[role="option"]')) event.preventDefault();
    });
    laptopSuggestions.addEventListener("click", function (event) {
      var option = event.target.closest('[role="option"]');
      if (option) selectLaptopSuggestion(option);
    });
    document.addEventListener("pointerdown", function (event) {
      if (!laptopSearchControl.contains(event.target)) closeLaptopSuggestions();
    });

    productCategory.addEventListener("change", setPhoneMode);
    productCategory.addEventListener("change", setLaptopMode);
    imeiInput.addEventListener("input", function () {
      phoneVerified = false;
      productTitle.value = "";
      phoneSpecs.hidden = true;
      phoneSpecsValue.textContent = "";
      productSubmit.disabled = true;
      phoneLookupStatus.textContent = "Verify this IMEI to load the phone model.";
    });

    phoneLookupButton.addEventListener("click", async function () {
      var imei = imeiInput.value.trim();
      if (!/^[0-9]{15}$/.test(imei)) {
        phoneVerified = false;
        productTitle.value = "";
        productSubmit.disabled = true;
        phoneLookupStatus.textContent = "Enter a valid 15-digit IMEI.";
        imeiInput.focus();
        return;
      }
      phoneLookupButton.disabled = true;
      phoneLookupStatus.textContent = "Checking the phone catalog...";
      try {
        var response = await fetch("/dashboard/products/phone-lookup", {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
          body: new URLSearchParams({ category_id: productCategory.value, imei: imei }),
          credentials: "same-origin",
        });
        var result = await response.json();
        if (!response.ok || !result.found) {
          phoneVerified = false;
          productTitle.value = "";
          phoneSpecs.hidden = true;
          phoneSpecsValue.textContent = "";
          productSubmit.disabled = true;
          phoneLookupStatus.textContent = result.message || "Phone verification failed. Try again.";
          return;
        }
        phoneVerified = true;
        productTitle.value = result.title;
        phoneSpecsValue.textContent = result.modelDetails;
        phoneSpecs.hidden = !result.modelDetails;
        productSubmit.disabled = productPhotoInput.disabled;
        phoneLookupStatus.textContent = "Verified: " + result.brand + " — " + result.modelDetails +
          ". You can now enter the price, location and description.";
      } catch {
        phoneVerified = false;
        productTitle.value = "";
        phoneSpecs.hidden = true;
        phoneSpecsValue.textContent = "";
        productSubmit.disabled = true;
        phoneLookupStatus.textContent = "Phone verification is unavailable. Please try again.";
      } finally {
        phoneLookupButton.disabled = false;
      }
    });

    setPhoneMode();
    setLaptopMode();
  }

  // ---- Guided product listing steps ----
  var productForm = document.querySelector("[data-product-upload-form]");
  var stepper = document.querySelector("[data-form-stepper]");
  if (productForm && stepper) {
    var formSteps = Array.from(productForm.querySelectorAll("[data-form-step]"));
    var stepLinks = Array.from(stepper.querySelectorAll("[data-form-step-link]"));
    var currentFormStep = 1;
    var highestFormStep = 1;

    function canLeaveStep(number) {
      if (number === 1) {
        if (!productCategory.value) {
          productCategory.reportValidity();
          return false;
        }
        var requiresPhoneCheck = productCategory.value === productCategory.dataset.smartphoneCategory;
        if (requiresPhoneCheck && !phoneVerified) {
          phoneLookupStatus.textContent = "Verify this phone's IMEI before continuing.";
          imeiInput.focus();
          return false;
        }
        var requiresLaptopModel = productCategory.value === productCategory.dataset.laptopCategory;
        if (requiresLaptopModel && !laptopModelIdInput.value) {
          laptopLookupStatus.textContent = "Choose a laptop model from the suggestions.";
          laptopModelSearch.focus();
          return false;
        }
        return true;
      }
      var step = formSteps.find(function (item) { return Number(item.dataset.formStep) === number; });
      var fields = Array.from(step.querySelectorAll("input, select, textarea"));
      for (var i = 0; i < fields.length; i += 1) {
        if (!fields[i].checkValidity()) {
          fields[i].reportValidity();
          return false;
        }
      }
      return true;
    }

    function showFormStep(number, focusHeading) {
      formSteps.forEach(function (step) {
        var active = Number(step.dataset.formStep) === number;
        step.hidden = !active;
        if (active && focusHeading !== false) step.querySelector(".product-form-step-heading h2")?.focus();
      });
      stepLinks.forEach(function (link) {
        var linkStep = Number(link.dataset.formStepLink);
        link.disabled = linkStep > highestFormStep;
        link.classList.toggle("is-current", linkStep === number);
        link.classList.toggle("is-complete", linkStep < number);
        if (linkStep === number) link.setAttribute("aria-current", "step");
        else link.removeAttribute("aria-current");
      });
      currentFormStep = number;
    }

    function advanceToStep(number) {
      for (var stepNumber = currentFormStep; stepNumber < number; stepNumber += 1) {
        if (!canLeaveStep(stepNumber)) return;
      }
      highestFormStep = Math.max(highestFormStep, number);
      showFormStep(number);
    }

    productForm.querySelectorAll("[data-step-next]").forEach(function (button) {
      button.addEventListener("click", function () {
        advanceToStep(Number(button.dataset.stepNext) + 1);
      });
    });
    productForm.querySelectorAll("[data-step-back]").forEach(function (button) {
      button.addEventListener("click", function () {
        showFormStep(Number(button.dataset.stepBack) - 1);
      });
    });
    stepLinks.forEach(function (link) {
      link.addEventListener("click", function () {
        var target = Number(link.dataset.formStepLink);
        if (target < currentFormStep) showFormStep(target);
        else if (target > currentFormStep) advanceToStep(target);
      });
    });
    productForm.addEventListener("submit", function (event) {
      for (var index = 0; index < formSteps.length; index += 1) {
        var step = formSteps[index];
        var invalidField = Array.from(step.querySelectorAll("input, select, textarea")).find(function (field) {
          return !field.checkValidity();
        });
        if (invalidField) {
          event.preventDefault();
          showFormStep(Number(step.dataset.formStep));
          invalidField.reportValidity();
          return;
        }
        if (Number(step.dataset.formStep) === 1 && productCategory.value === productCategory.dataset.smartphoneCategory && !phoneVerified) {
          event.preventDefault();
          showFormStep(1);
          phoneLookupStatus.textContent = "Verify this phone's IMEI before publishing.";
          imeiInput.focus();
          return;
        }
        if (Number(step.dataset.formStep) === 1 && productCategory.value === productCategory.dataset.laptopCategory && !laptopModelIdInput.value) {
          event.preventDefault();
          showFormStep(1);
          laptopLookupStatus.textContent = "Choose a laptop model from the suggestions.";
          laptopModelSearch.focus();
          return;
        }
      }
    });
    showFormStep(1, false);
  }

  var translations = {
    en: { buy: "Buy", sell: "Sell", members: "Commissioners", categories: "Categories", marketplace: "Marketplace", sold: "Sold items", how: "How it works", about: "About", signin: "Sign in", copyright: "Copyright", rightsReserved: "All rights reserved.", developedBy: "Developed by" },
    rw: { buy: "Gura", sell: "Gurisha", members: "Abakomiseri", categories: "Ibyiciro", marketplace: "Isoko", sold: "Ibicuruzwa byagurishijwe", how: "Uko bikora", about: "Ibyerekeye", signin: "Injira", copyright: "Uburenganzira bw'umwanditsi", rightsReserved: "Uburenganzira bwose burasigasirwa.", developedBy: "Byakozwe na" },
    fr: { buy: "Acheter", sell: "Vendre", members: "Commissaires", categories: "Catégories", marketplace: "Marché", sold: "Articles vendus", how: "Comment ça marche", about: "À propos", signin: "Se connecter", copyright: "Droits d’auteur", rightsReserved: "Tous droits réservés.", developedBy: "Développé par" }
  };
  var pageCopy = {
    "RWANDA'S DIGITAL MARKETPLACE": ["ISOKO RY'UBUCURUZI RYO MU RWANDA", "LE MARCHÉ NUMÉRIQUE DU RWANDA"],
    "SOLD": ["BYAGURISHIJWE", "VENDU"],
    "Find what matters.": ["Shaka icyo ukeneye.", "Trouvez ce qui compte."],
    "Trade with confidence.": ["Gura kandi ugurishe wizeye.", "Achetez et vendez en toute confiance."],
    "Discover trusted listings across electronics, property, vehicles, home, agriculture, fashion and local services. Compare options and connect directly.": ["Shakisha amatangazo yizewe y'ikoranabuhanga, imitungo, ibinyabiziga, ibikoresho byo mu rugo, ubuhinzi, imyambaro na serivisi zo mu karere. Gereranya kandi uvugane n'abagurisha.", "Découvrez des annonces fiables dans l'électronique, l'immobilier, les véhicules, la maison, l'agriculture, la mode et les services locaux. Comparez et contactez directement les vendeurs."],
    "Explore marketplace": ["Reba ku isoko", "Explorer le marché"],
    "Start selling": ["Tangira kugurisha", "Commencer à vendre"],
    "A smarter way to discover": ["Uburyo bwiza bwo gushakisha", "Une façon plus simple de découvrir"],
    "Explore": ["Shakisha", "Explorer"],
    "Browse eight useful marketplace categories": ["Reba ibyiciro umunani by'ingenzi ku isoko", "Parcourez huit catégories utiles du marché"],
    "Local": ["Hafi yawe", "À proximité"],
    "Discover opportunities across Rwanda": ["Menya amahirwe hirya no hino mu Rwanda", "Découvrez des possibilités partout au Rwanda"],
    "Informed": ["Menya neza", "Bien informé"],
    "Seller review and listing moderation": ["Kugenzura abagurisha n'amatangazo", "Vérification des vendeurs et modération des annonces"],
    "Explore categories": ["Reba ibyiciro", "Explorer les catégories"],
    "Browse by what you are looking for.": ["Shakisha ukurikije icyo ushaka.", "Parcourez selon vos besoins."],
    "All categories →": ["Ibyiciro byose →", "Toutes les catégories →"],
    "Electronics": ["Ibyuma by'ikoranabuhanga", "Électronique"],
    "Phones, computers and home technology": ["Telefoni, mudasobwa n'ikoranabuhanga ryo mu rugo", "Téléphones, ordinateurs et technologie domestique"],
    "Vehicles": ["Ibinyabiziga", "Véhicules"],
    "Cars, motorcycles and transport": ["Imodoka, moto n'ibinyabiziga", "Voitures, motos et transport"],
    "Houses": ["Amazu", "Maisons"],
    "Phones": ["Telefoni", "Téléphones"],
    "Speakers": ["Indangururamajwi", "Haut-parleurs"],
    "Computers": ["Mudasobwa", "Ordinateurs"],
    "Homes, apartments and commercial property": ["Amazu, ibyumba n'imitungo y'ubucuruzi", "Maisons, appartements et immobilier commercial"],
    "Land": ["Ubutaka", "Terrains"],
    "Residential, commercial and agricultural plots": ["Ubutaka bwo guturamo, ubucuruzi n'ubuhinzi", "Terrains résidentiels, commerciaux et agricoles"],
    "Home & Garden": ["Urugo n'ubusitani", "Maison et jardin"],
    "Furniture, appliances and garden supplies": ["Ibikoresho byo mu rugo, ibikoresho by'amashanyarazi n'ubusitani", "Meubles, appareils et articles de jardin"],
    "Agriculture": ["Ubuhinzi", "Agriculture"],
    "Farm equipment, livestock and produce": ["Ibikoresho by'ubuhinzi, amatungo n'umusaruro", "Matériel agricole, élevage et produits"],
    "Fashion & Accessories": ["Imyambaro n'ibikoresho biyiherekeza", "Mode et accessoires"],
    "Clothing, footwear and personal accessories": ["Imyambaro, inkweto n'ibikoresho by'umuntu", "Vêtements, chaussures et accessoires personnels"],
    "Business & Services": ["Ubucuruzi na serivisi", "Entreprise et services"],
    "Business equipment and local services": ["Ibikoresho by'ubucuruzi na serivisi zo mu karere", "Équipement professionnel et services locaux"],
    "Recently listed": ["Ibishyizwe ku isoko vuba", "Ajouts récents"],
    "Latest available products from sellers.": ["Ibicuruzwa biheruka kuboneka ku bagurisha.", "Les derniers produits disponibles auprès des vendeurs."],
    "View all →": ["Reba byose →", "Tout voir →"],
    "No live listings yet. Once sellers publish approved products, they will appear here.": ["Nta bicuruzwa birashyirwa ku isoko. Ibicuruzwa byemejwe bizagaragara hano.", "Aucune annonce n'est encore publiée. Les produits approuvés apparaîtront ici."],
    "Connecting Rwanda to trusted local opportunities.": ["Duhuza u Rwanda n'amahirwe yizewe yo mu gihugu.", "Relier le Rwanda à des opportunités locales fiables."],
    "Verify important details before every transaction.": ["Banza ugenzure amakuru y'ingenzi mbere ya buri gikorwa.", "Vérifiez les informations importantes avant chaque transaction."],
    "Available products": ["Ibicuruzwa bihari", "Produits disponibles"],
    "Discover items currently available from WasaFi sellers.": ["Reba ibicuruzwa biboneka ku bagurisha ba WasaFi.", "Découvrez les produits actuellement proposés par les vendeurs WasaFi."],
    "Search products...": ["Shakisha ibicuruzwa...", "Rechercher des produits..."],
    "Search": ["Shakisha", "Rechercher"],
    "No available products found.": ["Nta bicuruzwa bihari byabonetse.", "Aucun produit disponible trouvé."],
    "View listing ↗": ["Reba itangazo ↗", "Voir l'annonce ↗"],
    "No product photos uploaded yet": ["Nta mafoto y'igicuruzwa yashyizweho", "Aucune photo du produit n'a encore été ajoutée"],
    "Your purchase inquiry was sent to the seller.": ["Ubutumwa bwo kubaza ku kugura bwoherejwe ku ugurisha.", "Votre demande d'achat a été envoyée au vendeur."],
    "Enter a message up to 2,000 characters.": ["Andika ubutumwa butarengeje inyuguti 2.000.", "Saisissez un message de 2 000 caractères maximum."],
    "Location:": ["Aho giherereye:", "Lieu :"],
    "Not provided": ["Nta makuru yatanzwe", "Non renseigné"],
    "Condition:": ["Imimerere:", "État :"],
    "Availability:": ["Uko gihagaze:", "Disponibilité :"],
    "Description": ["Ibisobanuro", "Description"],
    "No description provided.": ["Nta bisobanuro byatanzwe.", "Aucune description fournie."],
    "Seller": ["Ugurisha", "Vendeur"],
    "View commissioner profile →": ["Reba umwirondoro wa komiseri →", "Voir le profil du commissaire →"],
    "Contact seller": ["Vugana n'ugurisha", "Contacter le vendeur"],
    "Seller contact details have not been shared.": ["Amakuru yo kuvugana n'ugurisha ntiyashyizweho.", "Les coordonnées du vendeur n'ont pas été communiquées."],
    "Purchase": ["Gura", "Acheter"],
    "Interested in this product?": ["Urifuza iki gicuruzwa?", "Ce produit vous intéresse ?"],
    "Tell the seller what you would like to know or arrange.": ["Bwira ugurisha ibyo wifuza kumenya cyangwa kuganiraho.", "Indiquez au vendeur ce que vous souhaitez savoir ou organiser."],
    "Send purchase inquiry": ["Ohereza ubutumwa bwo kugura", "Envoyer une demande d'achat"],
    "Sign in": ["Injira", "Se connecter"],
    "to send a purchase inquiry.": ["kugira ngo wohereze ubutumwa bwo kugura.", "pour envoyer une demande d'achat."],
    "Report this listing": ["Tanga raporo kuri iri tangazo", "Signaler cette annonce"],
    "Commissioners": ["Abakomiseri", "Commissaires"],
    "Meet the verified commissioners who help clients complete deals and prepare products for resale.": ["Menya abakomiseri bemejwe bafasha abakiriya kurangiza amasezerano no gutegura ibicuruzwa byo kongera kugurisha.", "Découvrez les commissaires vérifiés qui aident les clients à conclure des transactions et à préparer les produits pour la revente."],
    "Location not provided": ["Aho biherereye ntihagaragajwe", "Lieu non renseigné"],
    "Not rated yet": ["Nta manota birahabwa", "Pas encore évalué"],
    "No commissioner profiles are available yet.": ["Nta myirondoro y'abakomiseri iraboneka.", "Aucun profil de commissaire n'est encore disponible."],
    "VERIFIED WASAFI COMMISSIONER": ["KOMISERI WA WASAFI WEMEJWE", "COMMISSAIRE WASAFI VÉRIFIÉ"],
    "Registered name:": ["Izina ryanditse:", "Nom enregistré :"],
    "No bio has been added.": ["Nta mwirondoro mugufi wongeweho.", "Aucune biographie n'a été ajoutée."],
    "Rate this commissioner": ["Ha amanota komiseri", "Évaluer ce commissaire"],
    "Rating": ["Amanota", "Évaluation"],
    "5 - Excellent": ["5 - Cyiza cyane", "5 - Excellent"],
    "4 - Good": ["4 - Cyiza", "4 - Bien"],
    "3 - Fair": ["3 - Hagati", "3 - Moyen"],
    "2 - Poor": ["2 - Kibi", "2 - Médiocre"],
    "1 - Bad": ["1 - Kibi cyane", "1 - Mauvais"],
    "Comment (optional)": ["Igitekerezo (si ngombwa)", "Commentaire (facultatif)"],
    "Save rating": ["Bika amanota", "Enregistrer l'évaluation"],
    "Available products": ["Ibicuruzwa bihari", "Produits disponibles"],
    "Rating history": ["Amateka y'amanota", "Historique des évaluations"],
    "No ratings yet": ["Nta manota arahabwa", "Aucune évaluation"],
    "Categories": ["Ibyiciro", "Catégories"],
    "Marketplace categories": ["Ibyiciro by'isoko", "Catégories du marché"],
    "Choose a main category, then narrow down using its subcategories.": ["Hitamo icyiciro, hanyuma uhitemo ikindi cyiciro kirushijeho gusobanura.", "Choisissez une catégorie principale, puis affinez avec ses sous-catégories."],
    "Browse subcategories": ["Reba ibyiciro birimo", "Parcourir les sous-catégories"],
    "CATEGORY": ["ICYICIRO", "CATÉGORIE"],
    "Select a subcategory to refine your search.": ["Hitamo icyiciro kirambuye kugira ngo ushakishe neza.", "Sélectionnez une sous-catégorie pour affiner votre recherche."],
    "Sold products": ["Ibicuruzwa byagurishijwe", "Produits vendus"],
    "See products marked as sold by their sellers.": ["Reba ibicuruzwa abagurisha bagaragaje ko byagurishijwe.", "Consultez les produits marqués comme vendus par leurs vendeurs."],
    "No sold listings are available to display yet.": ["Nta bicuruzwa byagurishijwe bihari byo kwerekana.", "Aucune annonce vendue n'est disponible pour le moment."],
    "About": ["Ibyerekeye", "À propos"],
    "About WasaFi Light Market": ["Ibyerekeye WasaFi Light Market", "À propos de WasaFi Light Market"],
    "WasaFi Light Market is a Rwanda-focused digital marketplace designed to make it easier to discover and compare electronics, vehicles, property, home and garden goods, agricultural products, fashion and local services.": ["WasaFi Light Market ni isoko ryo kuri murandasi ryibanda ku Rwanda, rigufasha kubona no kugereranya ikoranabuhanga, ibinyabiziga, imitungo, ibikoresho byo mu rugo, ibikomoka ku buhinzi, imyambaro na serivisi zo mu karere.", "WasaFi Light Market est une place de marché numérique axée sur le Rwanda, conçue pour découvrir et comparer l'électronique, les véhicules, l'immobilier, la maison, l'agriculture, la mode et les services locaux."],
    "Clients can buy and list products. WasaFi commissioners help clients manage product deals and record company purchases and sales.": ["Abakiriya bashobora kugura no gushyira ibicuruzwa ku isoko. Abakomiseri ba WasaFi bafasha mu masezerano no kwandika ibyo sosiyete igura n'ibyo igurisha.", "Les clients peuvent acheter et publier des produits. Les commissaires WasaFi aident à gérer les transactions et à enregistrer les achats et ventes de l'entreprise."],
    "WasaFi does not replace independent checks of ownership, condition, title documents or transaction safety. Buyers should verify important details before paying.": ["WasaFi ntisimbura kugenzura nyir'igicuruzwa, imimerere yacyo, ibyangombwa cyangwa umutekano w'igikorwa. Abaguzi bagomba kugenzura amakuru y'ingenzi mbere yo kwishyura.", "WasaFi ne remplace pas les vérifications indépendantes de propriété, d'état, de documents ou de sécurité. Les acheteurs doivent vérifier les détails importants avant de payer."],
    "How it works": ["Uko bikora", "Comment ça marche"],
    "How WasaFi works": ["Uko WasaFi ikora", "Comment fonctionne WasaFi"],
    "Create a client account": ["Fungura konti y'umukiriya", "Créer un compte client"],
    "Anyone can sign up to browse, buy and submit products for review.": ["Umuntu wese ashobora gufungura konti, gushakisha, kugura no kohereza ibicuruzwa bisuzumwa.", "Tout le monde peut créer un compte pour parcourir, acheter et soumettre des produits à l'examen."],
    "List a product": ["Shyira igicuruzwa ku isoko", "Publier un produit"],
    "Add the product details, location, price and contact information for company review.": ["Ongeraho ibisobanuro, aho giherereye, igiciro n'amakuru yo kuvugana nawe kugira ngo sosiyete ibisuzume.", "Ajoutez les détails, l'emplacement, le prix et les coordonnées pour examen par l'entreprise."],
    "Connect with a commissioner": ["Vugana na komiseri", "Contacter un commissaire"],
    "Only verified commissioners and administrators can review pending client listings and contact sellers.": ["Abakomiseri bemejwe n'abayobozi gusa ni bo bashobora gusuzuma amatangazo y'abakiriya ategereje no kuvugana n'abagurisha.", "Seuls les commissaires vérifiés et les administrateurs peuvent examiner les annonces clients en attente et contacter les vendeurs."],
    "Complete a purchase": ["Soza ubuguzi", "Finaliser un achat"],
    "When a commissioner records a purchase, the product moves into that commissioner's available company listings.": ["Komiseri amaze kwandika ibyo yaguze, igicuruzwa kijya mu bicuruzwa bya sosiyete biboneka kuri we.", "Lorsqu'un commissaire enregistre un achat, le produit rejoint ses annonces d'entreprise disponibles."],
    "Record a resale": ["Andika kongera kugurisha", "Enregistrer une revente"],
    "Commissioners can record sales to clients and link the original purchase cost.": ["Abakomiseri bashobora kwandika ibyo bagurishije abakiriya no guhuza ikiguzi cyo kubigura.", "Les commissaires peuvent enregistrer les ventes aux clients et associer le coût d'achat initial."],
    "Rate a commissioner": ["Ha komiseri amanota", "Évaluer un commissaire"],
    "Clients can view commissioner profiles, contact information and dated rating history.": ["Abakiriya bashobora kubona imyirondoro, amakuru yo kuvugana n'abakomiseri n'amateka y'amanota.", "Les clients peuvent consulter les profils des commissaires, leurs coordonnées et l'historique des évaluations."],
    "Clients may buy and submit products for review. Pending client listings are handled by verified commissioners and administrators.": ["Abakiriya bashobora kugura no kohereza ibicuruzwa bisuzumwa. Amatangazo ategereje asuzumwa n'abakomiseri bemejwe n'abayobozi.", "Les clients peuvent acheter et soumettre des produits à l'examen. Les annonces en attente sont traitées par les commissaires vérifiés et les administrateurs."],
    "Welcome back": ["Urakaza neza", "Bon retour"],
    "Sign in to your WasaFi account.": ["Injira muri konti yawe ya WasaFi.", "Connectez-vous à votre compte WasaFi."],
    "or continue with email": ["cyangwa ukoreshe imeri", "ou continuer avec votre e-mail"],
    "Email": ["Imeyili", "E-mail"],
    "Password": ["Ijambo ry'ibanga", "Mot de passe"],
    "New to WasaFi?": ["Ni ubwa mbere ukoresha WasaFi?", "Nouveau sur WasaFi ?"],
    "Create an account": ["Fungura konti", "Créer un compte"],
    "Create your account": ["Fungura konti yawe", "Créer votre compte"],
    "Clients can browse, buy and list products. WasaFi commissioners manage client deals and record company purchases and sales.": ["Abakiriya bashobora gushakisha, kugura no gushyira ibicuruzwa ku isoko. Abakomiseri ba WasaFi bakurikirana amasezerano kandi bakandika ibyo sosiyete igura n'ibyo igurisha.", "Les clients peuvent parcourir, acheter et publier des produits. Les commissaires WasaFi gèrent les transactions et enregistrent les achats et ventes de l'entreprise."],
    "or register with email": ["cyangwa wiyandikishe ukoresheje imeri", "ou inscrivez-vous avec votre e-mail"],
    "Full name": ["Amazina yose", "Nom complet"],
    "Phone number": ["Nimero ya telefoni", "Numéro de téléphone"],
    "Password (at least 8 characters)": ["Ijambo ry'ibanga (inyuguti nibura 8)", "Mot de passe (8 caractères minimum)"],
    "Create buyer account": ["Fungura konti y'umukiriya", "Créer un compte client"],
    "Already registered?": ["Usanzwe ufite konti?", "Déjà inscrit ?"],
    "Continue with Google": ["Komeza ukoresheje Google", "Continuer avec Google"],
    "Google sign-in not configured": ["Kwinjira ukoresheje Google ntibirashyirwaho", "Connexion Google non configurée"],
    "An administrator needs to configure Google sign-in before it can be used.": ["Umuyobozi agomba kubanza gushyiraho uburyo bwo kwinjira ukoresheje Google.", "Un administrateur doit configurer la connexion Google avant son utilisation."],
    "Dashboard": ["Aho ukorera", "Tableau de bord"],
    "My dashboard": ["Aho nkorera", "Mon tableau de bord"],
    "Profile settings": ["Igenamiterere ry'umwirondoro", "Paramètres du profil"],
    "My listings": ["Amatangazo yanjye", "Mes annonces"],
    "List a product": ["Shyira igicuruzwa ku isoko", "Publier un produit"],
    "Create and manage product listings.": ["Kora kandi ucunge amatangazo y'ibicuruzwa.", "Créer et gérer des annonces de produits."],
    "Commissioner workspace": ["Aho komiseri akorera", "Espace du commissaire"],
    "Review client listings, inquiries and record transactions.": ["Suzuma amatangazo n'ubutumwa by'abakiriya, wandike n'ibikorwa.", "Examinez les annonces et demandes des clients, puis enregistrez les transactions."],
    "Report a problem": ["Tanga raporo y'ikibazo", "Signaler un problème"],
    "Administration": ["Ubuyobozi", "Administration"],
    "Moderate listings and manage marketplace data.": ["Suzuma amatangazo kandi ucunge amakuru y'isoko.", "Modérer les annonces et gérer les données du marché."],
    "Your profile": ["Umwirondoro wawe", "Votre profil"],
    "Update your profile photo and review your account information.": ["Hindura ifoto y'umwirondoro kandi urebe amakuru ya konti yawe.", "Modifiez votre photo et consultez les informations de votre compte."],
    "ACCOUNT SETTINGS": ["IMITERERE YA KONTI", "PARAMÈTRES DU COMPTE"],
    "YOUR ACCOUNT": ["KONTI YAWE", "VOTRE COMPTE"],
    "Profile": ["Umwirondoro", "Profil"],
    "Commissioner access": ["Uburenganzira bwa komiseri", "Accès commissaire"],
    "Profile photo": ["Ifoto y'umwirondoro", "Photo de profil"],
    "A clear photo helps people recognize your account.": ["Ifoto igaragara neza ifasha abantu kumenya konti yawe.", "Une photo claire aide les autres à reconnaître votre compte."],
    "Click a photo to view it full size.": ["Kanda ku ifoto kugira ngo uyirebe yose.", "Cliquez sur une photo pour l'afficher en grand."],
    "PHOTO ADDED": ["IFOTO YARONGEWE", "PHOTO AJOUTÉE"],
    "NO PHOTO": ["NTA FOTO", "AUCUNE PHOTO"],
    "Choose photo": ["Hitamo ifoto", "Choisir une photo"],
    "Choose profile photo": ["Hitamo ifoto y'umwirondoro", "Choisir une photo de profil"],
    "View profile photo": ["Reba ifoto y'umwirondoro", "Voir la photo de profil"],
    "Close image": ["Funga ifoto", "Fermer l'image"],
    "Crop profile photo": ["Kata ifoto y'umwirondoro", "Recadrer la photo de profil"],
    "Drag the photo to position it, then adjust zoom.": ["Kurura ifoto uyishyire aho ushaka, hanyuma uhindure uko yegereye.", "Faites glisser la photo pour la positionner, puis réglez le zoom."],
    "Crop preview": ["Reba uko ifoto izaba imeze", "Aperçu du recadrage"],
    "Zoom": ["Kwegera", "Zoom"],
    "Cancel": ["Kureka", "Annuler"],
    "Use this crop": ["Emeza iki gice", "Utiliser ce recadrage"],
    "Adjust crop before saving.": ["Banza uhindure uko ifoto ikatwa mbere yo kuyibika.", "Ajustez le recadrage avant d'enregistrer."],
    "The selected photo could not be loaded. Choose another image.": ["Ifoto wahisemo ntiyafungutse. Hitamo indi foto.", "La photo sélectionnée n'a pas pu être chargée. Choisissez une autre image."],
    "The cropped photo could not be created. Please try again.": ["Ifoto yaciwe ntiyakozwe. Ongera ugerageze.", "Le recadrage n'a pas pu être créé. Veuillez réessayer."],
    "The cropped photo could not be prepared. Please try again.": ["Ifoto yaciwe ntiyateguwe. Ongera ugerageze.", "La photo recadrée n'a pas pu être préparée. Veuillez réessayer."],
    "Choose a profile photo before saving.": ["Hitamo ifoto y'umwirondoro mbere yo kubika.", "Choisissez une photo de profil avant d'enregistrer."],
    "Selected profile photo preview": ["Igaragaza ry'ifoto y'umwirondoro wahisemo", "Aperçu de la photo de profil sélectionnée"],
    "JPG, PNG or WebP. Maximum file size: 3 MB.": ["JPG, PNG cyangwa WebP. Ingano ntarengwa: 3 MB.", "JPG, PNG ou WebP. Taille maximale : 3 Mo."],
    "Choose a JPG, PNG or WebP image no larger than 3 MB.": ["Hitamo ifoto ya JPG, PNG cyangwa WebP itarengeje 3 MB.", "Choisissez une image JPG, PNG ou WebP de 3 Mo maximum."],
    "No new photo selected": ["Nta foto nshya wahisemo", "Aucune nouvelle photo sélectionnée"],
    "Save profile photo": ["Bika ifoto y'umwirondoro", "Enregistrer la photo de profil"],
    "Remove photo": ["Kuraho ifoto", "Supprimer la photo"],
    "Account details": ["Amakuru ya konti", "Détails du compte"],
    "Your sign-in information and marketplace role.": ["Amakuru yo kwinjira n'uruhare rwawe ku isoko.", "Vos informations de connexion et votre rôle sur le marché."],
    "Email address": ["Aderesi ya imeri", "Adresse e-mail"],
    "Account type": ["Ubwoko bwa konti", "Type de compte"],
    "New product": ["Igicuruzwa gishya", "Nouveau produit"],
    "New product listing": ["Itangazo rishya ry'igicuruzwa", "Nouvelle annonce de produit"],
    "Product title": ["Izina ry'igicuruzwa", "Nom du produit"],
    "Location": ["Aho giherereye", "Lieu"],
    "Category / subcategory": ["Icyiciro / icyiciro kirambuye", "Catégorie / sous-catégorie"],
    "Select category": ["Hitamo icyiciro", "Choisir une catégorie"],
    "Price (RWF)": ["Igiciro (RWF)", "Prix (RWF)"],
    "Condition": ["Imimerere", "État"],
    "Used": ["Byarakoreshejwe", "Occasion"],
    "New": ["Gishya", "Neuf"],
    "Refurbished": ["Cyasanwe", "Reconditionné"],
    "Not applicable": ["Ntibireba", "Sans objet"],
    "Product photos": ["Amafoto y'igicuruzwa", "Photos du produit"],
    "Add up to 6 images; two clear angles are recommended. Images are resized and compressed before upload.": ["Ongeraho amafoto agera kuri 6; turasaba amafoto abiri agaragaza impande zitandukanye. Amafoto agabanywa kandi agatunganywa mbere yo koherezwa.", "Ajoutez jusqu'à 6 photos ; deux angles nets sont recommandés. Les images sont redimensionnées et compressées avant l'envoi."],
    "Choose product photos": ["Hitamo amafoto y'igicuruzwa", "Choisir les photos du produit"],
    "JPG, PNG or WebP · up to 15 MB per original photo": ["JPG, PNG cyangwa WebP · kugeza kuri 15 MB kuri buri foto", "JPG, PNG ou WebP · jusqu'à 15 Mo par photo originale"],
    "Photos are optimized in your browser before they are sent.": ["Amafoto ategurwa muri mushakisha mbere yo koherezwa.", "Les photos sont optimisées dans votre navigateur avant l'envoi."],
    "You selected more than 6 photos. Please select 6 or fewer.": ["Wahisemo amafoto arenze 6. Hitamo 6 cyangwa munsi yayo.", "Vous avez sélectionné plus de 6 photos. Choisissez-en 6 ou moins."],
    "Submit product for review": ["Ohereza igicuruzwa gisuzumwe", "Soumettre le produit pour vérification"],
    "Edit public profile": ["Hindura umwirondoro ugaragara", "Modifier le profil public"],
    "Client products awaiting review": ["Ibicuruzwa by'abakiriya bitegereje gusuzumwa", "Produits clients en attente d'examen"],
    "No customer listings are waiting for review.": ["Nta tangazo ry'umukiriya ritegereje gusuzumwa.", "Aucune annonce client en attente de vérification."],
    "View listing": ["Reba itangazo", "Voir l'annonce"],
    "Approve listing": ["Emeza itangazo", "Approuver l'annonce"],
    "Purchase price paid to client (RWF)": ["Igiciro cyishyuwe umukiriya (RWF)", "Prix d'achat payé au client (RWF)"],
    "Complete purchase and add to my listings": ["Soza ubuguzi wongere igicuruzwa ku byo ngurisha", "Terminer l'achat et ajouter à mes annonces"],
    "Purchase completed. The product is now available in your company listings.": ["Ubuguzi bwarangiye. Igicuruzwa ubu kiri mu bicuruzwa bya sosiyete yawe biboneka.", "Achat terminé. Le produit est maintenant disponible dans vos annonces d'entreprise."],
    "Purchase inquiries": ["Ubutumwa bwo kugura", "Demandes d'achat"],
    "Inquiry accepted. When the deal is complete, enter the agreed sale amount to record the sale.": ["Ubusabe bwemewe. Amasezerano arangiye, andika amafaranga mwemeranyijweho kugira ngo igurisha ryandikwe.", "Demande acceptée. Une fois l'accord conclu, saisissez le montant convenu pour enregistrer la vente."],
    "The inquiry was closed.": ["Ubusabe bwafunzwe.", "La demande a été clôturée."],
    "Deal completed. The sale was recorded and administrators were notified.": ["Amasezerano yarangiye. Igurisha ryanditswe kandi abayobozi bamenyeshejwe.", "Accord conclu. La vente a été enregistrée et les administrateurs ont été avertis."],
    "Enter a valid sale amount greater than zero.": ["Andika amafaranga y'igurisha yemewe arenze zeru.", "Saisissez un montant de vente valide supérieur à zéro."],
    "This inquiry or listing is no longer available for a sale.": ["Ubu busabe cyangwa iri tangazo ntibikiboneka kugurishwa.", "Cette demande ou annonce n'est plus disponible à la vente."],
    "Another inquiry has already been accepted for this listing.": ["Ubundi busabe bumaze kwemerwa kuri iri tangazo.", "Une autre demande a déjà été acceptée pour cette annonce."],
    "Deal accepted · in progress": ["Ubusabe bwemewe · burimo gukorwa", "Demande acceptée · en cours"],
    "New inquiry": ["Ubusabe bushya", "Nouvelle demande"],
    "Accept inquiry": ["Emera ubusabe", "Accepter la demande"],
    "Close inquiry": ["Funga ubusabe", "Clôturer la demande"],
    "Mark deal done": ["Shyira akamenyetso ko amasezerano arangiye", "Marquer l'accord comme terminé"],
    "Close without sale": ["Funga utagurishije", "Clôturer sans vente"],
    "No customers have asked about your listings yet.": ["Nta mukiriya urabaza ku matangazo yawe.", "Aucun client n'a encore posé de question sur vos annonces."],
    "Contacted": ["Twavuganye", "Contacté"],
    "Close inquiry": ["Funga ubusabe", "Clôturer la demande"],
    "Update": ["Hindura", "Mettre à jour"],
    "My company listings": ["Amatangazo yanjye ya sosiyete", "Mes annonces d'entreprise"],
    "Buyer name": ["Izina ry'uguze", "Nom de l'acheteur"],
    "Buyer phone/contact": ["Telefoni/amakuru y'uguze", "Téléphone/coordonnées de l'acheteur"],
    "Sale amount": ["Amafaranga yagurishijweho", "Montant de la vente"],
    "No recorded purchase cost": ["Nta giciro cyo kugura cyanditswe", "Aucun coût d'achat enregistré"],
    "Record sale": ["Andika igicuruzwa", "Enregistrer la vente"],
    "Suspend listing": ["Hagarika itangazo", "Suspendre l'annonce"],
    "Make available": ["Gishyire ku isoko", "Rendre disponible"],
    "Report to admin": ["Menyesha umuyobozi", "Signaler à l'administrateur"],
    "No company listings yet.": ["Nta matangazo ya sosiyete arahari.", "Aucune annonce d'entreprise pour le moment."],
    "Record an offline transaction": ["Andika igikorwa cyabereye hanze ya murandasi", "Enregistrer une transaction hors ligne"],
    "Transaction": ["Igikorwa", "Transaction"],
    "Company buys from a client": ["Sosiyete igura ku mukiriya", "L'entreprise achète auprès d'un client"],
    "Company sells to a client": ["Sosiyete igurisha ku mukiriya", "L'entreprise vend à un client"],
    "Product or item": ["Igicuruzwa cyangwa ikintu", "Produit ou article"],
    "Client name": ["Izina ry'umukiriya", "Nom du client"],
    "Client contact": ["Amakuru yo kuvugana n'umukiriya", "Coordonnées du client"],
    "Purchase cost link (for a resale, optional)": ["Huza igiciro cyo kugura (si ngombwa ku byo wongera kugurisha)", "Lier le coût d'achat (facultatif pour une revente)"],
    "No linked purchase": ["Nta gikorwa cyo kugura gihujwe", "Aucun achat associé"],
    "Notes": ["Icyitonderwa", "Notes"],
    "Save transaction": ["Bika igikorwa", "Enregistrer la transaction"],
    "Record a business expense": ["Andika ikiguzi cya sosiyete", "Enregistrer une dépense professionnelle"],
    "Date": ["Itariki", "Date"],
    "Save expense": ["Bika ikiguzi", "Enregistrer la dépense"],
    "Recent transactions": ["Ibikorwa biheruka", "Transactions récentes"],
    "Edit commissioner profile": ["Hindura umwirondoro wa komiseri", "Modifier le profil du commissaire"],
    "Employee ID and registered name are fixed by WasaFi. Add a nickname, location and bio for clients.": ["Nimero y'umukozi n'izina ryanditse ntibihinduka. Ongeraho akazina, aho uherereye n'umwirondoro bigaragarire abakiriya.", "L'identifiant et le nom enregistré sont fixés par WasaFi. Ajoutez un surnom, un lieu et une bio pour les clients."],
    "Company employee ID": ["Nimero y'umukozi wa sosiyete", "Identifiant d'employé"],
    "Registered name": ["Izina ryanditse", "Nom enregistré"],
    "Nickname (optional)": ["Akazina (si ngombwa)", "Surnom (facultatif)"],
    "Bio": ["Umwirondoro mugufi", "Biographie"],
    "Public contact phone": ["Telefoni igaragara ku mugaragaro", "Téléphone public"],
    "Save profile": ["Bika umwirondoro", "Enregistrer le profil"],
    "Apply to join the company team": ["Saba kwinjira mu bakozi ba sosiyete", "Demander à rejoindre l'équipe"],
    "COMMISSIONER ACCESS": ["UBURENGANZIRA BWA KOMISERI", "ACCÈS COMMISSAIRE"],
    "Open commissioner workspace": ["Fungura aho komiseri akorera", "Ouvrir l'espace du commissaire"],
    "Administrator accounts do not need commissioner verification.": ["Konti z'abayobozi ntizikeneye kwemezwa nka komisere.", "Les comptes administrateur n'ont pas besoin de vérification de commissaire."],
    "Commissioner access is not currently active. Contact a WasaFi administrator for help.": ["Uburenganzira bwawe bwa komiseri ntiburakora. Vugana n'umuyobozi wa WasaFi.", "Votre accès de commissaire n'est pas actif. Contactez un administrateur WasaFi."],
    "PENDING REVIEW": ["BIRASUZUMWA", "EN ATTENTE DE VÉRIFICATION"],
    "Your company employee ID application is awaiting administrator approval.": ["Ubusabe bwawe bwo gukoresha nimero y'umukozi burategereje kwemezwa n'umuyobozi.", "Votre demande liée à l'identifiant d'employé attend l'approbation d'un administrateur."],
    "Your previous application was rejected. You may apply again.": ["Ubusabe bwawe bwa mbere bwanze. Ushobora kongera gusaba.", "Votre demande précédente a été refusée. Vous pouvez réessayer."],
    "Commissioner access is for authorized WasaFi employees. Enter your registered employee ID and upload a clear profile photo. An administrator will review your application. Clients do not need commissioner access to buy or list products.": ["Uburenganzira bwa komiseri bugenewe abakozi ba WasaFi babiherewe uburenganzira. Andika nimero yawe y'umukozi kandi wohereze ifoto igaragara neza. Umuyobozi azasuzuma ubusabe. Abakiriya ntibakeneye ubu burenganzira kugira ngo bagure cyangwa bashyire ibicuruzwa ku isoko.", "L'accès commissaire est réservé au personnel autorisé de WasaFi. Saisissez votre identifiant et ajoutez une photo claire. Un administrateur examinera votre demande. Les clients n'ont pas besoin de cet accès pour acheter ou publier."],
    "Company employee ID": ["Nimero y'umukozi wa sosiyete", "Identifiant d'employé"],
    "Profile photo": ["Ifoto y'umwirondoro", "Photo de profil"],
    "JPG, PNG or WebP · maximum 3 MB.": ["JPG, PNG cyangwa WebP · ntirenze 3 MB.", "JPG, PNG ou WebP · 3 Mo maximum."],
    "Apply for commissioner access": ["Saba uburenganzira bwa komiseri", "Demander l'accès commissaire"],
    "Report a problem": ["Tanga raporo y'ikibazo", "Signaler un problème"],
    "Help us review suspicious listings or account activity.": ["Dufashe gusuzuma amatangazo cyangwa ibikorwa biteye amakenga.", "Aidez-nous à examiner les annonces ou activités suspectes."],
    "Product ID (if applicable)": ["Nimero y'igicuruzwa (niba ihari)", "Identifiant du produit (si applicable)"],
    "Reason": ["Impamvu", "Motif"],
    "Suspected scam": ["Uburiganya bukekwa", "Arnaque présumée"],
    "Misleading information": ["Amakuru ayobya", "Informations trompeuses"],
    "Ownership concern": ["Ikibazo ku nyir'igicuruzwa", "Problème de propriété"],
    "Inappropriate content": ["Ibikubiyemo bidakwiye", "Contenu inapproprié"],
    "Other": ["Ikindi", "Autre"],
    "Explain the problem": ["Sobanura ikibazo", "Expliquez le problème"],
    "Submit report": ["Ohereza raporo", "Envoyer le signalement"],
    "WASAFI CONTROL CENTER": ["UBUYOBOZI BWA WASAFI", "CENTRE DE CONTRÔLE WASAFI"],
    "Administrator console": ["Aho umuyobozi akorera", "Console d'administration"],
    "COMPANY TEAM": ["ABAKOZI BA SOSIYETE", "ÉQUIPE DE L'ENTREPRISE"],
    "Employee management": ["Gucunga abakozi", "Gestion des employés"],
    "Register authorized WasaFi employees and manage their IDs.": ["Andikisha abakozi bemerewe ba WasaFi kandi ucunge nimero zabo.", "Enregistrez le personnel autorisé de WasaFi et gérez ses identifiants."],
    "REGISTERED": ["BANDITSE", "ENREGISTRÉS"],
    "Employee ID": ["Nimero y'umukozi", "Identifiant d'employé"],
    "Employee full name": ["Amazina yose y'umukozi", "Nom complet de l'employé"],
    "Phone (optional)": ["Telefoni (si ngombwa)", "Téléphone (facultatif)"],
    "Register employee": ["Andikisha umukozi", "Enregistrer l'employé"],
    "Update details": ["Hindura amakuru", "Modifier les informations"],
    "Save": ["Bika", "Enregistrer"],
    "No employees registered yet.": ["Nta bakozi barandikwa.", "Aucun employé n'est encore enregistré."],
    "COMMISSIONER ACCOUNTS": ["KONTI Z'ABAKOMISERI", "COMPTES DES COMMISSAIRES"],
    "Add commissioner": ["Ongeraho komiseri", "Ajouter un commissaire"],
    "Create a verified commissioner login. Employee ID and registered name remain fixed on their profile.": ["Fungurira komiseri konti yagenzuwe. Nimero n'izina byanditse ntibihinduka ku mwirondoro we.", "Créez un accès commissaire vérifié. L'identifiant et le nom enregistré restent fixes sur son profil."],
    "Login email": ["Imeyili yo kwinjiriraho", "E-mail de connexion"],
    "Contact phone": ["Telefoni yo kuvugana", "Téléphone de contact"],
    "Initial password (8+ characters)": ["Ijambo ry'ibanga rya mbere (inyuguti 8+)", "Mot de passe initial (8 caractères ou plus)"],
    "Create verified commissioner account": ["Fungura konti ya komiseri yemejwe", "Créer un compte commissaire vérifié"],
    "No commissioner accounts have been added.": ["Nta konti z'abakomiseri zongewemo.", "Aucun compte de commissaire n'a été ajouté."],
    "Pending commissioner applications": ["Ubusabe bwa komisere butegereje", "Demandes de commissaire en attente"],
    "Confirm each applicant's identity and active company employment using an authorized company source before approval.": ["Mbere yo kwemeza, genzura umwirondoro n'akazi ka buri usaba ukoresheje amakuru yemewe ya sosiyete.", "Avant d'approuver, vérifiez l'identité et l'emploi actif de chaque candidat auprès d'une source autorisée."],
    "There are no pending commissioner applications.": ["Nta busabe bwa komiseri butegereje.", "Aucune demande de commissaire n'est en attente."],
    "Pending product approvals": ["Ibicuruzwa bitegereje kwemezwa", "Produits en attente d'approbation"],
    "Approve": ["Emeza", "Approuver"],
    "Reject": ["Anga", "Refuser"],
    "No pending listings.": ["Nta matangazo ategereje kwemezwa.", "Aucune annonce en attente."],
    "Business income statement": ["Raporo y'ibyinjira n'ibisohoka bya sosiyete", "État des résultats de l'entreprise"],
    "Recorded sales": ["Ibyagurishijwe byanditswe", "Ventes enregistrées"],
    "Cost of goods sold": ["Ikiguzi cy'ibicuruzwa byagurishijwe", "Coût des marchandises vendues"],
    "Gross profit": ["Inyungu mbisi", "Bénéfice brut"],
    "Expenses": ["Ibisohoka", "Dépenses"],
    "Net income": ["Inyungu nyakuri", "Bénéfice net"],
    "Purchases from clients": ["Ibyaguzwe ku bakiriya", "Achats auprès des clients"],
    "Net income = sales minus linked purchase costs and recorded business expenses.": ["Inyungu nyakuri = ibyagurishijwe ukuyemo ikiguzi cyo kugura n'ibindi bisohoka byanditswe.", "Bénéfice net = ventes moins coûts d'achat associés et dépenses enregistrées."],
    "Export Excel workbook": ["Ohereza raporo muri Excel", "Exporter le rapport Excel"],
    "All recorded transactions": ["Ibikorwa byose byanditswe", "Toutes les transactions enregistrées"],
    "No company transactions recorded.": ["Nta bikorwa bya sosiyete byanditswe.", "Aucune transaction de l'entreprise enregistrée."],
    "Reports to review": ["Raporo zo gusuzuma", "Signalements à examiner"],
    "No open reports.": ["Nta raporo zifunguye zihari.", "Aucun signalement en cours."],
    "Reviewing": ["Birimo gusuzumwa", "En cours d'examen"],
    "Resolved": ["Byakemuwe", "Résolu"],
    "Dismissed": ["Byanzwe", "Rejeté"],
    "Keep listing status": ["Komeza uko itangazo rihagaze", "Conserver le statut de l'annonce"],
    "Remove listing": ["Kuraho itangazo", "Retirer l'annonce"],
    "Record how identity and employee status were independently verified.": ["Andika uko umwirondoro n'akazi byagenzuwe.", "Indiquez comment l'identité et l'emploi ont été vérifiés indépendamment."],
    "Approve commissioner": ["Emeza komiseri", "Approuver le commissaire"],
    "Reject application": ["Anga ubusabe", "Refuser la demande"],
    "No company listings yet.": ["Nta matangazo ya sosiyete arahari.", "Aucune annonce d'entreprise pour le moment."],
    "Choose language": ["Hitamo ururimi", "Choisir la langue"],
    "Search listings": ["Shakisha amatangazo", "Rechercher des annonces"],
    "Open navigation menu": ["Fungura menu y'ibyiciro", "Ouvrir le menu de navigation"],
    "Switch to dark mode": ["Hindura ujye ku buryo bwijimye", "Passer en mode sombre"],
    "Switch to light mode": ["Hindura ujye ku buryo busanzwe", "Passer en mode clair"],
    "Dark mode": ["Uburyo bwijimye", "Mode sombre"],
    "Light mode": ["Uburyo busanzwe", "Mode clair"],
    "View photo": ["Reba ifoto", "Voir la photo"],
    "Previous": ["Ibanjirije", "Précédent"],
    "Next": ["Ikurikira", "Suivant"],
    "Invalid email or password": ["Imeyili cyangwa ijambo ry'ibanga si byo", "E-mail ou mot de passe invalide"],
    "Enter email and password": ["Andika imeri n'ijambo ry'ibanga", "Saisissez votre e-mail et votre mot de passe"],
    "Too many attempts. Try again in a few minutes": ["Wagerageje inshuro nyinshi. Ongera ugerageze nyuma y'iminota mike.", "Trop de tentatives. Réessayez dans quelques minutes."],
    "Complete all required fields": ["Uzuza ahantu hose hasabwa", "Remplissez tous les champs obligatoires"],
    "Invalid registration details": ["Amakuru yo kwiyandikisha si yo", "Informations d'inscription invalides"],
    "An account with this email already exists": ["Konti ikoresha iyi meyili isanzwe ihari", "Un compte utilisant cet e-mail existe déjà"],
    "Registration failed": ["Kwiyandikisha byanze", "L'inscription a échoué"],
    "Account created. You can now sign in": ["Konti yarafunguwe. Ushobora kwinjira ubu.", "Compte créé. Vous pouvez maintenant vous connecter."],
    "Google sign-in not configured": ["Kwinjira ukoresheje Google ntibirashyirwaho", "Connexion Google non configurée"],
    "Google sign-in is not configured yet": ["Uburyo bwo kwinjira ukoresheje Google ntiburashyirwaho", "La connexion Google n'est pas encore configurée"],
    "Google sign-in was cancelled or failed": ["Kwinjira ukoresheje Google byahagaritswe cyangwa byanze", "La connexion Google a été annulée ou a échoué"],
    "Google sign-in session expired. Please try again": ["Igihe cyo kwinjira ukoresheje Google cyarangiye. Ongera ugerageze.", "La session de connexion Google a expiré. Réessayez."],
    "Could not verify your Google account": ["Ntitwashoboye kugenzura konti yawe ya Google", "Impossible de vérifier votre compte Google"],
    "This account is not active": ["Iyi konti ntikora", "Ce compte n'est pas actif"],
    "Could not complete Google sign-in": ["Ntitwashoboye kurangiza kwinjira ukoresheje Google", "Impossible de terminer la connexion Google"],
    "Account": ["Konti", "Compte"],
    "Log out": ["Sohoka", "Se déconnecter"],
    "Create account": ["Fungura konti", "Créer un compte"],
    "Not found": ["Ntabonetse", "Introuvable"],
    "The page or listing you requested does not exist.": ["Ipaji cyangwa itangazo wasabye ntiribaho.", "La page ou l'annonce demandée n'existe pas."],
    "Return home": ["Subira ahabanza", "Retour à l'accueil"],
    "Choose an image first.": ["Banza uhitemo ifoto.", "Choisissez d'abord une image."],
    "Use a JPG, PNG or WebP image no larger than 3 MB.": ["Koresha ifoto ya JPG, PNG cyangwa WebP itarengeje 3 MB.", "Utilisez une image JPG, PNG ou WebP de 3 Mo maximum."],
    "The image could not be saved to your profile.": ["Ifoto ntiyabashije kubikwa ku mwirondoro wawe.", "La photo n'a pas pu être enregistrée sur votre profil."],
    "Profile photo updated successfully.": ["Ifoto y'umwirondoro yahinduwe neza.", "Photo de profil mise à jour."],
    "Profile photo removed.": ["Ifoto y'umwirondoro yakuweho.", "Photo de profil supprimée."],
    "Visible on your account menu.": ["Bigaragara muri menu ya konti yawe.", "Visible dans le menu de votre compte."],
    "Your listings": ["Amatangazo yawe", "Vos annonces"],
    "You have not created any listings.": ["Nta matangazo urakora.", "Vous n'avez créé aucune annonce."],
    "Hello,": ["Muraho,", "Bonjour,"],
    "WasaFi user": ["Ukoresha WasaFi", "Utilisateur WasaFi"],
    "Pending client listings are handled by verified commissioners and administrators. When a commissioner records a completed purchase, the product moves into that commissioner's available company listings.": ["Amatangazo y'abakiriya ategereje asuzumwa n'abakomiseri bemejwe n'abayobozi. Komiseri amaze kwandika ibyo yaguze, igicuruzwa kijya mu bicuruzwa bye bya sosiyete biboneka.", "Les annonces clients en attente sont traitées par les commissaires vérifiés et les administrateurs. Après un achat enregistré, le produit rejoint les annonces disponibles du commissaire concerné."],
    "Use a JPG, PNG or WebP photo no larger than 3 MB.": ["Koresha ifoto ya JPG, PNG cyangwa WebP itarengeje 3 MB.", "Utilisez une photo JPG, PNG ou WebP de 3 Mo maximum."],
    "Select between 1 and 6 photos": ["Hitamo amafoto ari hagati ya 1 na 6", "Sélectionnez entre 1 et 6 photos"],
    "Each photo must be 5MB or smaller": ["Buri foto igomba kuba 5 MB cyangwa munsi yayo", "Chaque photo doit faire 5 Mo maximum"],
    "Only JPEG, PNG and WebP photos are allowed": ["Amafoto yemerewe ni JPEG, PNG na WebP gusa", "Seules les photos JPEG, PNG et WebP sont autorisées"],
    "Could not save product": ["Ntitwashoboye kubika igicuruzwa", "Impossible d'enregistrer le produit"],
    "Please check the form": ["Ongera ugenzure ibisubizo byuzuye", "Vérifiez le formulaire"],
    "Please choose a valid category": ["Hitamo icyiciro cyemewe", "Choisissez une catégorie valide"],
    "Client listing approved and published.": ["Itangazo ry'umukiriya ryemejwe kandi riratangazwa.", "Annonce client approuvée et publiée."],
    "Purchase completed. The product is now available in your company listings.": ["Ubuguzi bwarangiye. Igicuruzwa ubu kiri mu bicuruzwa bya sosiyete yawe biboneka.", "Achat terminé. Le produit est maintenant disponible dans vos annonces d'entreprise."],
    "Sale saved and product marked sold.": ["Igicuruzwa cyanditswe kandi kigaragazwa nk'icyagurishijwe.", "Vente enregistrée et produit marqué comme vendu."],
    "Offline transaction saved.": ["Igikorwa cyo hanze ya murandasi cyanditswe.", "Transaction hors ligne enregistrée."],
    "Business expense saved.": ["Ikiguzi cya sosiyete cyanditswe.", "Dépense professionnelle enregistrée."],
    "Listing status updated.": ["Imiterere y'itangazo yahinduwe.", "Statut de l'annonce mis à jour."],
    "That client listing is no longer waiting for review.": ["Iri tangazo ntiritegereje gusuzumwa.", "Cette annonce client n'est plus en attente de vérification."],
    "That product is no longer available for this action.": ["Icyo gicuruzwa ntikiboneka kuri iki gikorwa.", "Ce produit n'est plus disponible pour cette action."],
    "That purchase cost is already linked to a sale.": ["Ikiguzi cyo kugura cyamaze guhuzwa n'igurisha.", "Ce coût d'achat est déjà associé à une vente."],
    "Enter a valid purchase amount.": ["Andika amafaranga y'igura yemewe.", "Saisissez un montant d'achat valide."],
    "Check the buyer name, contact, sale amount and purchase-cost selection.": ["Ongera ugenzure izina n'amakuru y'uguze, amafaranga n'ikiguzi cyo kugura wahisemo.", "Vérifiez le nom et les coordonnées de l'acheteur, le montant et le coût d'achat choisi."],
    "That listing status is not valid.": ["Uko itangazo rihagaze si byo.", "Le statut de cette annonce est invalide."],
    "Check the offline transaction details.": ["Ongera ugenzure amakuru y'igikorwa cyo hanze ya murandasi.", "Vérifiez les détails de la transaction hors ligne."],
    "Check the expense details.": ["Ongera ugenzure amakuru y'ikiguzi.", "Vérifiez les détails de la dépense."],
    "Your commissioner access is active.": ["Uburenganzira bwawe bwa komiseri burakora.", "Votre accès de commissaire est actif."],
    "Contact a WasaFi administrator for help.": ["Vugana n'umuyobozi wa WasaFi kugira ngo agufashe.", "Contactez un administrateur WasaFi pour obtenir de l'aide."],
    "Application submitted. An administrator will review it.": ["Ubusabe bwoherejwe. Umuyobozi azabusuzuma.", "Demande envoyée. Un administrateur l'examinera."],
    "Enter a valid employee ID (2–100 characters).": ["Andika nimero y'umukozi yemewe (inyuguti 2–100).", "Saisissez un identifiant valide (2 à 100 caractères)."],
    "Upload a profile photo.": ["Ohereza ifoto y'umwirondoro.", "Téléversez une photo de profil."],
    "This account or employee ID is not eligible for seller access.": ["Iyi konti cyangwa nimero y'umukozi ntibyemerewe uburenganzira bwo kuba umukozi.", "Ce compte ou identifiant ne permet pas l'accès vendeur."],
    "You have already submitted an application.": ["Usanzwe wohereje ubusabe.", "Vous avez déjà soumis une demande."],
    "Too many attempts. Please try again in 24 hours.": ["Wagerageje inshuro nyinshi. Ongera ugerageze nyuma y'amasaha 24.", "Trop de tentatives. Réessayez dans 24 heures."],
    "The photo could not be processed. Please try again.": ["Ifoto ntiyatunganyijwe. Ongera ugerageze.", "La photo n'a pas pu être traitée. Réessayez."],
    "The application could not be submitted. Please try again.": ["Ubusabe ntibwashoboye koherezwa. Ongera ugerageze.", "La demande n'a pas pu être envoyée. Réessayez."],
    "Please check the report details": ["Ongera ugenzure amakuru ya raporo", "Vérifiez les détails du signalement"],
    "Product ID is not valid": ["Nimero y'igicuruzwa si yo", "L'identifiant du produit est invalide"],
    "Product ID was not found": ["Nta gicuruzwa gifite iyo nimero cyabonetse", "Aucun produit correspondant à cet identifiant n'a été trouvé"],
    "Report submitted. Thank you": ["Raporo yoherejwe. Murakoze.", "Signalement envoyé. Merci."],
    "Could not submit report": ["Ntitwashoboye kohereza raporo", "Impossible d'envoyer le signalement"],
    "Employee management": ["Gucunga abakozi", "Gestion des employés"],
    "Register authorized WasaFi employees and manage their IDs.": ["Andikisha abakozi bemerewe ba WasaFi kandi ucunge nimero zabo.", "Enregistrez le personnel autorisé de WasaFi et gérez ses identifiants."],
    "Employee registered successfully.": ["Umukozi yanditswe neza.", "Employé enregistré."],
    "Employee details updated successfully.": ["Amakuru y'umukozi yahinduwe neza.", "Informations de l'employé mises à jour."],
    "Commissioner application approved.": ["Ubusabe bwa komiseri bwemejwe.", "Demande de commissaire approuvée."],
    "Commissioner application rejected.": ["Ubusabe bwa komiseri bwanze.", "Demande de commissaire refusée."],
    "Product approved and now live.": ["Igicuruzwa cyemejwe kandi kiri ku isoko.", "Produit approuvé et publié."],
    "Product rejected.": ["Igicuruzwa cyanzwe.", "Produit refusé."],
    "Verified commissioner account created.": ["Konti ya komiseri yemejwe kandi irafungurwa.", "Compte commissaire vérifié créé."],
    "Report status updated.": ["Imiterere ya raporo yahinduwe.", "Statut du signalement mis à jour."],
    "The review could not be saved. Check the database function and try again.": ["Igenzura ntiryabashije kubikwa. Ongera ugenzure imikorere ya sisitemu.", "La décision n'a pas pu être enregistrée. Vérifiez la fonction de base de données et réessayez."],
    "This product is no longer awaiting approval.": ["Iki gicuruzwa ntikigitegereje kwemezwa.", "Ce produit n'est plus en attente d'approbation."],
    "The product decision could not be saved.": ["Icyemezo ku gicuruzwa nticyabashije kubikwa.", "La décision concernant le produit n'a pas pu être enregistrée."],
    "This application is no longer pending.": ["Ubu busabe ntibugitegereje gusuzumwa.", "Cette demande n'est plus en attente."],
    "The employee record is not active. The application was not approved.": ["Amakuru y'umukozi ntakora. Ubusabe ntibwemejwe.", "Le dossier de l'employé n'est pas actif. La demande n'a pas été approuvée."],
    "The applicant account is not eligible for seller approval.": ["Konti y'usaba ntiyemerewe kwemezwa nk'umukozi.", "Le compte du candidat ne peut pas être approuvé comme vendeur."],
    "Check the employee ID, name and phone details.": ["Ongera ugenzure nimero y'umukozi, izina na telefoni.", "Vérifiez l'identifiant, le nom et le téléphone de l'employé."],
    "That employee ID is already registered.": ["Iyo nimero y'umukozi isanzwe yanditse.", "Cet identifiant d'employé est déjà enregistré."],
    "Employee details could not be saved.": ["Amakuru y'umukozi ntiyabashije kubikwa.", "Les informations de l'employé n'ont pas pu être enregistrées."],
    "Check the employee ID, name, email, phone and password.": ["Ongera ugenzure nimero y'umukozi, izina, imeri, telefoni n'ijambo ry'ibanga.", "Vérifiez l'identifiant, le nom, l'e-mail, le téléphone et le mot de passe."],
    "That employee ID is already registered with a different name.": ["Iyo nimero y'umukozi yanditse ku rindi zina.", "Cet identifiant est déjà associé à un autre nom."],
    "A commissioner account already exists for that employee ID or email.": ["Konti ya komiseri isanzwe ihari kuri iyo nimero cyangwa imeri.", "Un compte commissaire existe déjà pour cet identifiant ou cet e-mail."],
    "The commissioner account could not be created.": ["Konti ya komiseri ntiyabashije gufungurwa.", "Le compte commissaire n'a pas pu être créé."],
    "Check the report update details.": ["Ongera ugenzure amakuru yo guhindura raporo.", "Vérifiez les détails de mise à jour du signalement."],
    "An operation failed. Please check the details and try again.": ["Igikorwa cyanze. Ongera ugenzure amakuru maze ugerageze.", "Une opération a échoué. Vérifiez les détails et réessayez."],
    "Check the employee ID, name and phone details.": ["Ongera ugenzure nimero y'umukozi, izina na telefoni.", "Vérifiez l'identifiant, le nom et le téléphone de l'employé."],
    "Company status:": ["Uko sosiyete ihagaze:", "Statut de l'entreprise :"],
    "Account:": ["Konti:", "Compte :"],
    "Reported by": ["Byatangajwe na", "Signalé par"],
    "Account report": ["Raporo ya konti", "Signalement de compte"],
    "Reported listing": ["Itangazo ryatangajwe", "Annonce signalée"],
    "PHOTO": ["IFOTO", "PHOTO"],
    "Applicant profile": ["Umwirondoro w'usaba", "Profil du candidat"],
    "Administrator review notes (optional)": ["Icyitonderwa cy'umuyobozi (si ngombwa)", "Notes d'examen de l'administrateur (facultatif)"],
    "Employee name": ["Izina ry'umukozi", "Nom de l'employé"],
    "Status for": ["Imiterere ya", "Statut de"],
    "Company status for": ["Imiterere ya sosiyete ya", "Statut de l'entreprise de"],
    "Keep listing status": ["Komeza uko itangazo rihagaze", "Conserver le statut de l'annonce"],
    "Update": ["Hindura", "Mettre à jour"],
    "available": ["kirahari", "disponible"],
    "pending approval": ["gitegereje kwemezwa", "en attente d'approbation"],
    "sold": ["cyaragurishijwe", "vendu"],
    "suspended": ["cyahagaritswe", "suspendu"],
    "reported": ["cyatangajwe", "signalé"],
    "rejected": ["cyanzwe", "refusé"],
    "active": ["irakora", "actif"],
    "inactive": ["ntikora", "inactif"],
    "admin": ["umuyobozi", "administrateur"],
    "seller": ["umugurisha", "vendeur"],
    "buyer": ["umukiriya", "client"]
  };

  var modeButton = document.querySelector("[data-mode-toggle]");
  var modeIcon = document.querySelector("[data-mode-icon]");
  var language = localStorage.getItem("wasafi-language");
  if (!translations[language]) language = "en";
  var originalTexts = new WeakMap();
  var originalAttributes = new WeakMap();
  var originalTitle = document.title;
  var originalDescription = document.querySelector('meta[name="description"]')?.content || "";

  function localize(value, code) {
    var localized = pageCopy[value];
    return code === "en" || !localized ? value : localized[code === "rw" ? 0 : 1];
  }

  function updateMode() {
    var dark = document.documentElement.dataset.theme === "dark";
    if (modeIcon) modeIcon.textContent = dark ? "☀" : "☾";
    if (modeButton) {
      modeButton.setAttribute("aria-label", localize(dark ? "Switch to light mode" : "Switch to dark mode", language));
      modeButton.setAttribute("title", localize(dark ? "Light mode" : "Dark mode", language));
    }
  }
  updateMode();
  if (modeButton) {
    modeButton.addEventListener("click", function () {
      var next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("wasafi-theme", next);
      updateMode();
    });
  }

  function applyLanguage(code) {
    var strings = translations[code] || translations.en;
    document.documentElement.lang = code === "rw" ? "rw" : (code === "fr" ? "fr" : "en");
    updateMode();
    var label = document.querySelector("[data-language-label]");
    if (label) label.textContent = code.toUpperCase();
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      if (strings[el.dataset.i18n]) el.textContent = strings[el.dataset.i18n];
    });
    var navText = {
      "/members": "members",
      "/categories": "categories",
      "/products": "marketplace",
      "/sold": "sold",
      "/how-it-works": "how",
      "/about": "about"
    };
    document.querySelectorAll("[data-nav]").forEach(function (el) {
      var key = navText[el.getAttribute("href")];
      if (key && strings[key]) el.textContent = strings[key];
    });
    var signIn = document.querySelector(".login-link");
    if (signIn) signIn.lastChild && (signIn.lastChild.textContent = " " + strings.signin);

    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var textNode;
    while ((textNode = walker.nextNode())) {
      var parent = textNode.parentElement;
      if (!parent || parent.closest("script,style,noscript,textarea,[data-no-translate],[data-i18n],[data-nav],.login-link")) continue;
      if (!originalTexts.has(textNode)) originalTexts.set(textNode, textNode.nodeValue);
      var original = originalTexts.get(textNode);
      var trimmed = original.trim();
      if (!trimmed) continue;
      var leading = original.match(/^\s*/)[0];
      var trailing = original.match(/\s*$/)[0];
      textNode.nodeValue = leading + localize(trimmed, code) + trailing;
    }

    document.querySelectorAll("[placeholder],[aria-label],[alt]").forEach(function (el) {
      if (el.closest("[data-no-translate]")) return;
      if (!originalAttributes.has(el)) originalAttributes.set(el, {});
      var attributes = originalAttributes.get(el);
      ["placeholder", "aria-label", "alt"].forEach(function (name) {
        if (!el.hasAttribute(name)) return;
        if (!(name in attributes)) attributes[name] = el.getAttribute(name);
        el.setAttribute(name, localize(attributes[name], code));
      });
    });

    var titleParts = originalTitle.split(" | WasaFi Light Market");
    document.title = localize(titleParts[0], code) + (titleParts.length > 1 ? " | WasaFi Light Market" : "");
    var description = document.querySelector('meta[name="description"]');
    if (description) description.content = localize(originalDescription, code);
  }
  applyLanguage(language);
  document.querySelectorAll("[data-language]").forEach(function (button) {
    button.addEventListener("click", function () {
      language = button.dataset.language;
      localStorage.setItem("wasafi-language", language);
      applyLanguage(language);
      var menu = button.closest("details");
      if (menu) menu.removeAttribute("open");
    });
  });

  // ---- Authentication password controls ----
  document.querySelectorAll("[data-password-toggle]").forEach(function (button) {
    button.addEventListener("click", function () {
      var input = document.getElementById(button.dataset.passwordToggle);
      if (!input) return;
      var visible = input.type === "password";
      input.type = visible ? "text" : "password";
      button.textContent = visible ? "Hide" : "Show";
      button.setAttribute("aria-label", visible ? "Hide password" : "Show password");
      button.setAttribute("aria-pressed", String(visible));
    });
  });

  var strengthInput = document.querySelector("[data-password-strength-input]");
  if (strengthInput) {
    var strength = document.querySelector("[data-password-strength]");
    var strengthBar = document.querySelector("[data-password-strength-bar]");
    var strengthText = document.querySelector("[data-password-strength-text]");
    var updatePasswordStrength = function () {
      var value = strengthInput.value;
      var checks = [
        value.length >= 12 && value.length <= 200,
        /[a-z]/.test(value),
        /[A-Z]/.test(value),
        /\d/.test(value),
        /[^A-Za-z0-9\s]/.test(value)
      ];
      var score = checks.filter(Boolean).length;
      var strong = score === checks.length;
      if (strength) strength.dataset.strength = value ? (strong ? "strong" : score >= 3 ? "medium" : "weak") : "empty";
      if (strengthBar) strengthBar.style.width = (score * 20) + "%";
      if (strengthText) {
        strengthText.textContent = !value
          ? "Use 12+ characters with uppercase, lowercase, a number, and a symbol."
          : strong
            ? "Strong password."
            : "Add " + [
              checks[0] ? "" : "12+ characters",
              checks[1] ? "" : "a lowercase letter",
              checks[2] ? "" : "an uppercase letter",
              checks[3] ? "" : "a number",
              checks[4] ? "" : "a symbol"
            ].filter(Boolean).join(", ") + ".";
      }
      strengthInput.setCustomValidity(value && !strong
        ? "Use 12+ characters with uppercase, lowercase, a number, and a symbol."
        : "");
    };
    strengthInput.addEventListener("input", updatePasswordStrength);
    updatePasswordStrength();
  }

  var confirmationInput = document.querySelector("[data-password-confirm]");
  if (confirmationInput) {
    var registrationPassword = document.querySelector("[data-password-strength-input]");
    var confirmationMessage = document.querySelector("[data-password-confirm-message]");
    var updatePasswordConfirmation = function () {
      var mismatch = Boolean(confirmationInput.value && registrationPassword &&
        confirmationInput.value !== registrationPassword.value);
      confirmationInput.setCustomValidity(mismatch ? "Passwords do not match." : "");
      if (confirmationMessage) {
        confirmationMessage.textContent = !confirmationInput.value
          ? ""
          : mismatch ? "Passwords do not match." : "Passwords match.";
        confirmationMessage.dataset.match = confirmationInput.value && !mismatch ? "true" : "false";
      }
    };
    confirmationInput.addEventListener("input", updatePasswordConfirmation);
    if (registrationPassword) registrationPassword.addEventListener("input", updatePasswordConfirmation);
    updatePasswordConfirmation();
  }

  var deleteNotificationsForm = document.querySelector("[data-delete-notifications]");
  if (deleteNotificationsForm) {
    var notificationSelections = Array.from(document.querySelectorAll("[data-notification-select]"));
    var selectAllNotifications = document.querySelector("[data-notification-select-all]");
    var deleteAllNotifications = deleteNotificationsForm.querySelector("[data-delete-all]");
    var deleteNotificationsButton = deleteNotificationsForm.querySelector("[data-delete-notifications-submit]");
    var updateNotificationSelection = function () {
      var selectedCount = notificationSelections.filter(function (checkbox) { return checkbox.checked; }).length;
      var allSelected = selectedCount === notificationSelections.length;
      if (selectAllNotifications) {
        selectAllNotifications.checked = allSelected;
        selectAllNotifications.indeterminate = selectedCount > 0 && !allSelected;
      }
      if (deleteAllNotifications) deleteAllNotifications.disabled = !allSelected;
      if (deleteNotificationsButton) {
        deleteNotificationsButton.disabled = selectedCount === 0;
        deleteNotificationsButton.textContent = selectedCount
          ? "Delete selected (" + selectedCount + ")"
          : "Delete selected";
      }
    };
    if (selectAllNotifications) {
      selectAllNotifications.addEventListener("change", function () {
        notificationSelections.forEach(function (checkbox) {
          checkbox.checked = selectAllNotifications.checked;
        });
        updateNotificationSelection();
      });
    }
    notificationSelections.forEach(function (checkbox) {
      checkbox.addEventListener("change", updateNotificationSelection);
    });
    deleteNotificationsForm.addEventListener("submit", function (event) {
      var selectedCount = notificationSelections.filter(function (checkbox) { return checkbox.checked; }).length;
      if (!selectedCount) {
        event.preventDefault();
        return;
      }
      var confirmMessage = selectedCount === notificationSelections.length
        ? "Delete all notifications? This cannot be undone."
        : "Delete the selected notifications? This cannot be undone.";
      if (!window.confirm(confirmMessage)) event.preventDefault();
    });
    updateNotificationSelection();
  }

  // ---- Temporary marketplace buy list ----
  var marketplaceCards = Array.from(document.querySelectorAll("[data-marketplace-product]"));
  var marketplaceCart = document.querySelector("[data-marketplace-cart]");
  if (marketplaceCards.length && marketplaceCart) {
    var selectedProducts = new Map();
    var cartCount = marketplaceCart.querySelector("[data-cart-count]");
    var cartPreview = marketplaceCart.querySelector("[data-cart-preview]");
    var cartBuyButton = marketplaceCart.querySelector("[data-cart-buy]");
    var cartClearButton = marketplaceCart.querySelector("[data-cart-clear]");
    var cartContactList = marketplaceCart.querySelector("[data-cart-contact-list]");
    var cartContactOptions = marketplaceCart.querySelector("[data-cart-contact-options]");

    var selectedProductFromCard = function (card) {
      var id = card.dataset.productId || "";
      var phone = card.dataset.productPhone || "";
      return {
        id: id,
        title: card.dataset.productTitle || "Marketplace product",
        seller: card.dataset.productSeller || "WasaFi seller",
        phone: /^\d{8,15}$/.test(phone) ? phone : "",
        price: card.dataset.productPrice || "",
      };
    };

    var renderCartContacts = function (products) {
      if (!cartContactOptions) return;
      cartContactOptions.replaceChildren();
      var sellerGroups = new Map();
      products.forEach(function (product) {
        var key = product.phone ? "phone:" + product.phone : "listing:" + product.id;
        if (!sellerGroups.has(key)) {
          sellerGroups.set(key, { seller: product.seller, phone: product.phone, products: [] });
        }
        sellerGroups.get(key).products.push(product);
      });

      sellerGroups.forEach(function (group) {
        var sellerGroup = document.createElement("div");
        sellerGroup.className = "marketplace-cart-seller";
        var heading = document.createElement("strong");
        heading.textContent = group.seller + " · " + group.products.length +
          " product" + (group.products.length === 1 ? "" : "s");
        sellerGroup.appendChild(heading);

        if (group.phone) {
          var message = "Hello, I am interested in buying these product(s):\n\n" +
            group.products.map(function (product, index) {
              var listingUrl = new URL("/products/" + encodeURIComponent(product.id), window.location.origin);
              return (index + 1) + ". " + product.title +
                (product.price ? " (" + product.price + ")" : "") + "\n" + listingUrl.toString();
            }).join("\n\n") +
            "\n\nPlease let me know how I can purchase them.";
          var whatsapp = document.createElement("a");
          whatsapp.className = "btn product-whatsapp-action";
          whatsapp.href = "https://wa.me/" + group.phone + "?text=" + encodeURIComponent(message);
          whatsapp.target = "_blank";
          whatsapp.rel = "noopener noreferrer";
          whatsapp.textContent = "Continue with " + group.seller + " on WhatsApp";
          sellerGroup.appendChild(whatsapp);
        } else {
          var fallback = document.createElement("p");
          fallback.textContent = "WhatsApp contact is unavailable. Open a listing to send its seller an inquiry:";
          sellerGroup.appendChild(fallback);
          group.products.forEach(function (product) {
            var listing = document.createElement("a");
            listing.href = "/products/" + encodeURIComponent(product.id);
            listing.textContent = product.title;
            sellerGroup.appendChild(listing);
          });
        }
        cartContactOptions.appendChild(sellerGroup);
      });
    };

    var updateMarketplaceCart = function () {
      var products = Array.from(selectedProducts.values());
      marketplaceCart.hidden = products.length === 0;
      if (cartCount) cartCount.textContent = String(products.length);
      if (cartPreview) {
        cartPreview.textContent = products.length
          ? products.slice(0, 2).map(function (product) { return product.title; }).join(", ") +
            (products.length > 2 ? " and " + (products.length - 2) + " more" : "")
          : "Select products with the heart to start your buy list.";
      }
      if (cartContactList && !cartContactList.hidden) renderCartContacts(products);
    };

    marketplaceCards.forEach(function (card) {
      var toggle = card.querySelector("[data-cart-toggle]");
      if (!toggle) return;
      toggle.addEventListener("click", function () {
        var product = selectedProductFromCard(card);
        if (selectedProducts.has(product.id)) {
          selectedProducts.delete(product.id);
          toggle.setAttribute("aria-pressed", "false");
          toggle.setAttribute("aria-label", "Add " + product.title + " to buy list");
          toggle.querySelector("span").textContent = "♡";
          card.classList.remove("is-in-buy-list");
        } else {
          selectedProducts.set(product.id, product);
          toggle.setAttribute("aria-pressed", "true");
          toggle.setAttribute("aria-label", "Remove " + product.title + " from buy list");
          toggle.querySelector("span").textContent = "♥";
          card.classList.add("is-in-buy-list");
        }
        updateMarketplaceCart();
      });
    });

    if (cartBuyButton) {
      cartBuyButton.addEventListener("click", function () {
        if (!selectedProducts.size || !cartContactList) return;
        renderCartContacts(Array.from(selectedProducts.values()));
        cartContactList.hidden = !cartContactList.hidden;
        cartBuyButton.setAttribute("aria-expanded", String(!cartContactList.hidden));
      });
    }

    if (cartClearButton) {
      cartClearButton.addEventListener("click", function () {
        selectedProducts.clear();
        marketplaceCards.forEach(function (card) {
          card.classList.remove("is-in-buy-list");
          var toggle = card.querySelector("[data-cart-toggle]");
          if (!toggle) return;
          toggle.setAttribute("aria-pressed", "false");
          toggle.setAttribute("aria-label", "Add " + (card.dataset.productTitle || "product") + " to buy list");
          toggle.querySelector("span").textContent = "♡";
        });
        if (cartContactList) cartContactList.hidden = true;
        if (cartBuyButton) cartBuyButton.setAttribute("aria-expanded", "false");
        updateMarketplaceCart();
      });
    }

    updateMarketplaceCart();
  }

  // ---- Product gallery (product detail page) ----
  document.querySelectorAll("[data-gallery]").forEach(function (gallery) {
    var main = gallery.querySelector("[data-gallery-main]");
    var counter = gallery.querySelector("[data-gallery-counter]");
    var buttons = gallery.querySelectorAll(".gallery-thumbnails button");
    var steps = gallery.querySelectorAll("[data-gallery-step]");
    var currentIndex = 0;

    function showPhoto(index, direction) {
      if (!buttons.length) return;
      var nextIndex = (index + buttons.length) % buttons.length;
      if (nextIndex === currentIndex) return;

      currentIndex = nextIndex;
      var selected = buttons[nextIndex];
      main.src = selected.dataset.src;
      main.alt = gallery.dataset.galleryTitle + " - photo " + (nextIndex + 1);
      buttons.forEach(function (button) { button.classList.remove("active"); });
      selected.classList.add("active");
      if (counter) counter.textContent = "Photo " + (nextIndex + 1) + " of " + counter.dataset.total;

      if (main.animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        main.animate([
          { opacity: 0.55, transform: "translateX(" + (direction * 18) + "px)" },
          { opacity: 1, transform: "translateX(0)" },
        ], { duration: 240, easing: "ease-out" });
      }
    }

    buttons.forEach(function (button) {
      button.addEventListener("click", function () {
        var index = Number(button.dataset.index);
        showPhoto(index, index > currentIndex ? 1 : -1);
      });
    });

    steps.forEach(function (button) {
      button.addEventListener("click", function () {
        var direction = Number(button.dataset.galleryStep);
        showPhoto(currentIndex + direction, direction);
      });
    });
  });

  // ---- Product photos: preview and compress before upload ----
  var input = document.getElementById("product-images");
  if (input) {
    var max = Number(input.dataset.max || 6);
    var maxSourceBytes = Number(input.dataset.maxSourceSize || 15 * 1024 * 1024);
    var maxUploadBytes = 5 * 1024 * 1024;
    var grid = document.querySelector("[data-image-previews]");
    var warning = document.querySelector("[data-image-warning]");
    var status = document.querySelector("[data-image-status]");
    var form = input.form;
    var submitButton = form.querySelector("[data-product-submit]");
    var urls = [];
    var processing = false;
    var imagesReady = false;

    function formatBytes(bytes) {
      return bytes < 1024 * 1024
        ? Math.max(1, Math.round(bytes / 1024)) + " KB"
        : (bytes / (1024 * 1024)).toFixed(1) + " MB";
    }

    function renderPreviews(files) {
      urls.forEach(function (u) { URL.revokeObjectURL(u); });
      urls = [];
      grid.textContent = "";
      files.forEach(function (file, index) {
        var url = URL.createObjectURL(file);
        urls.push(url);
        var box = document.createElement("div");
        box.className = "upload-preview";
        var img = document.createElement("img");
        img.src = url;
        img.alt = file.name;
        var label = document.createElement("small");
        label.textContent = (index + 1) + ". " + file.name + " · " + formatBytes(file.size);
        box.appendChild(img);
        box.appendChild(label);
        grid.appendChild(box);
      });
    }

    function loadImage(file) {
      return new Promise(function (resolve, reject) {
        var image = new Image();
        var url = URL.createObjectURL(file);
        image.onload = function () {
          URL.revokeObjectURL(url);
          resolve(image);
        };
        image.onerror = function () {
          URL.revokeObjectURL(url);
          reject(new Error("A selected photo could not be opened. Please choose another image."));
        };
        image.src = url;
      });
    }

    function canvasBlob(canvas, quality) {
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error("A selected photo could not be compressed. Please try another image."));
        }, "image/jpeg", quality);
      });
    }

    async function compressPhoto(file) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        throw new Error("Choose JPG, PNG or WebP photos only.");
      }
      if (file.size > maxSourceBytes) {
        throw new Error("Each original photo must be 15 MB or smaller.");
      }
      var image = await loadImage(file);
      var width = image.naturalWidth;
      var height = image.naturalHeight;
      if (!width || !height || width * height > 40000000) {
        throw new Error("A photo is too large to process. Choose an image under 40 megapixels.");
      }
      var scale = Math.min(1, 1600 / Math.max(width, height));
      var canvas = document.createElement("canvas");
      var context = canvas.getContext("2d");
      if (!context) throw new Error("Photo compression is unavailable in this browser.");
      var blob = null;
      var qualities = [0.82, 0.72, 0.62, 0.55];
      for (var attempt = 0; attempt < qualities.length; attempt++) {
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        blob = await canvasBlob(canvas, qualities[attempt]);
        if (blob.size <= maxUploadBytes) break;
        scale *= 0.85;
      }
      if (!blob || blob.size > maxUploadBytes) {
        throw new Error("This photo could not be reduced below the 5 MB upload limit.");
      }
      var baseName = file.name.replace(/\.[^.]+$/, "") || "product-photo";
      return new File([blob], baseName + ".jpg", {
        type: "image/jpeg",
        lastModified: file.lastModified,
      });
    }

    input.addEventListener("change", async function () {
      warning.hidden = true;
      imagesReady = false;
      var files = Array.prototype.slice.call(input.files || []);
      if (!files.length) {
        renderPreviews([]);
        status.textContent = "Choose photos to preview and optimize before upload.";
        return;
      }
      if (files.length > max) {
        input.value = "";
        renderPreviews([]);
        warning.textContent = "Choose " + max + " photos or fewer.";
        warning.hidden = false;
        status.textContent = "The selected photos were not uploaded.";
        return;
      }
      processing = true;
      input.disabled = true;
      submitButton.disabled = true;
      status.textContent = "Compressing photos before upload...";
      try {
        var optimized = [];
        for (var i = 0; i < files.length; i++) {
          status.textContent = "Optimizing photo " + (i + 1) + " of " + files.length + "...";
          optimized.push(await compressPhoto(files[i]));
        }
        var transfer = new DataTransfer();
        optimized.forEach(function (file) { transfer.items.add(file); });
        input.files = transfer.files;
        imagesReady = true;
        renderPreviews(optimized);
        var totalBytes = optimized.reduce(function (sum, file) { return sum + file.size; }, 0);
        status.textContent = optimized.length + " photo" + (optimized.length === 1 ? "" : "s") +
          " optimized and ready · " + formatBytes(totalBytes) + " total";
      } catch (error) {
        input.value = "";
        renderPreviews([]);
        warning.textContent = error instanceof Error ? error.message : "The photos could not be processed.";
        warning.hidden = false;
        status.textContent = "Select different photos to continue.";
      } finally {
        processing = false;
        input.disabled = false;
        submitButton.disabled = Boolean(phoneSection && !phoneSection.hidden && !phoneVerified);
      }
    });

    form.addEventListener("submit", function (event) {
      if (processing || ((input.files || []).length && !imagesReady)) {
        event.preventDefault();
        status.textContent = "Wait for photo compression to finish before publishing.";
        return;
      }
      if ((input.files || []).length > max) {
        event.preventDefault();
        warning.textContent = "Choose " + max + " photos or fewer.";
        warning.hidden = false;
      }
    });
  }

  // ---- Full-size profile photo viewer ----
  var imageViewer = document.querySelector("[data-image-viewer]");
  var imageViewerImage = document.querySelector("[data-image-viewer-image]");
  if (imageViewer && imageViewerImage) {
    function showImageViewer(image) {
      imageViewerImage.src = image.currentSrc || image.src;
      imageViewerImage.alt = image.alt || localize("Profile photo", language);
      imageViewer.showModal();
    }

    document.querySelectorAll("[data-image-viewer-trigger]").forEach(function (trigger) {
      trigger.addEventListener("click", function () {
        var image = trigger.querySelector("img");
        if (image) showImageViewer(image);
      });
    });

    document.querySelector("[data-image-viewer-close]")?.addEventListener("click", function () {
      imageViewer.close();
    });
    imageViewer.addEventListener("click", function (event) {
      if (event.target === imageViewer) imageViewer.close();
    });
  }

  // ---- Profile photo preview and validation ----
  var avatarInput = document.querySelector("[data-avatar-input]");
  var avatarForm = document.querySelector("[data-avatar-form]");
  if (avatarInput && avatarForm) {
    var preview = document.querySelector("[data-avatar-preview]");
    var fileName = document.querySelector("[data-avatar-file-name]");
    var warning = document.querySelector("[data-avatar-warning]");
    var cropDialog = document.querySelector("[data-avatar-crop-dialog]");
    var cropCanvas = document.querySelector("[data-avatar-crop-canvas]");
    var cropZoom = document.querySelector("[data-avatar-zoom]");
    var cropApply = document.querySelector("[data-avatar-crop-apply]");
    var cropWarning = document.querySelector("[data-avatar-crop-warning]");
    var cropContext = cropCanvas.getContext("2d");
    var sourceUrl = null;
    var previewUrl = null;
    var cropImage = null;
    var acceptedCroppedFile = null;
    var cropSize = cropCanvas.width;
    var cropBaseScale = 1;
    var cropScale = 1;
    var cropOffsetX = 0;
    var cropOffsetY = 0;
    var cropDragging = false;
    var cropPointerX = 0;
    var cropPointerY = 0;
    var maxAvatarBytes = 3 * 1024 * 1024;
    var allowedAvatarTypes = ["image/jpeg", "image/png", "image/webp"];

    function assignAvatarFile(file) {
      var transfer = new DataTransfer();
      transfer.items.add(file);
      avatarInput.files = transfer.files;
    }

    function constrainCrop() {
      var drawnWidth = cropImage.naturalWidth * cropScale;
      var drawnHeight = cropImage.naturalHeight * cropScale;
      cropOffsetX = Math.min(0, Math.max(cropSize - drawnWidth, cropOffsetX));
      cropOffsetY = Math.min(0, Math.max(cropSize - drawnHeight, cropOffsetY));
    }

    function drawCrop() {
      if (!cropImage || !cropContext) return;
      constrainCrop();
      cropContext.clearRect(0, 0, cropSize, cropSize);
      cropContext.fillStyle = "#111";
      cropContext.fillRect(0, 0, cropSize, cropSize);
      cropContext.drawImage(
        cropImage,
        cropOffsetX,
        cropOffsetY,
        cropImage.naturalWidth * cropScale,
        cropImage.naturalHeight * cropScale
      );
    }

    function releaseSourceImage() {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      sourceUrl = null;
      cropImage = null;
    }

    function cancelCrop() {
      if (cropDialog.open) cropDialog.close();
      releaseSourceImage();
      if (acceptedCroppedFile) {
        assignAvatarFile(acceptedCroppedFile);
        fileName.textContent = acceptedCroppedFile.name;
      } else {
        avatarInput.value = "";
        fileName.textContent = localize("No new photo selected", language);
      }
      avatarInput.setCustomValidity("");
      warning.hidden = true;
      cropWarning.hidden = true;
    }

    document.querySelectorAll("[data-avatar-crop-cancel]").forEach(function (button) {
      button.addEventListener("click", cancelCrop);
    });
    cropDialog.addEventListener("cancel", function (event) {
      event.preventDefault();
      cancelCrop();
    });

    cropZoom.addEventListener("input", function () {
      if (!cropImage) return;
      var nextScale = cropBaseScale * Number(cropZoom.value);
      var zoomFactor = nextScale / cropScale;
      cropOffsetX = cropSize / 2 - (cropSize / 2 - cropOffsetX) * zoomFactor;
      cropOffsetY = cropSize / 2 - (cropSize / 2 - cropOffsetY) * zoomFactor;
      cropScale = nextScale;
      drawCrop();
    });

    cropCanvas.addEventListener("pointerdown", function (event) {
      if (!cropImage) return;
      cropDragging = true;
      cropPointerX = event.clientX;
      cropPointerY = event.clientY;
      cropCanvas.setPointerCapture(event.pointerId);
    });
    cropCanvas.addEventListener("pointermove", function (event) {
      if (!cropDragging) return;
      var bounds = cropCanvas.getBoundingClientRect();
      var scaleFactor = cropSize / bounds.width;
      cropOffsetX += (event.clientX - cropPointerX) * scaleFactor;
      cropOffsetY += (event.clientY - cropPointerY) * scaleFactor;
      cropPointerX = event.clientX;
      cropPointerY = event.clientY;
      drawCrop();
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (eventName) {
      cropCanvas.addEventListener(eventName, function () { cropDragging = false; });
    });

    cropApply.addEventListener("click", function () {
      if (!cropImage) return;
      cropApply.disabled = true;
      cropCanvas.toBlob(function (blob) {
        cropApply.disabled = false;
        if (!blob) {
          cropWarning.textContent = localize("The cropped photo could not be created. Please try again.", language);
          cropWarning.hidden = false;
          return;
        }

        try {
          var croppedFile = new File([blob], "profile-photo.jpg", { type: "image/jpeg" });
          assignAvatarFile(croppedFile);
          acceptedCroppedFile = croppedFile;
          avatarInput.setCustomValidity("");
          warning.hidden = true;
          cropWarning.hidden = true;
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          previewUrl = URL.createObjectURL(blob);
          var image = document.createElement("img");
          image.className = "profile-preview-image";
          image.alt = localize("Selected profile photo preview", language);
          image.src = previewUrl;
          preview.replaceChildren(image);
          preview.disabled = false;
          preview.classList.add("is-viewable");
          fileName.textContent = croppedFile.name;
          cropDialog.close();
          releaseSourceImage();
        } catch (error) {
          console.error("PROFILE PHOTO CROP ERROR:", error);
          cropWarning.textContent = localize("The cropped photo could not be prepared. Please try again.", language);
          cropWarning.hidden = false;
        }
      }, "image/jpeg", 0.9);
    });

    avatarInput.addEventListener("change", function () {
      var file = avatarInput.files && avatarInput.files[0];
      releaseSourceImage();
      avatarInput.setCustomValidity("");
      warning.hidden = true;

      if (!file) {
        fileName.textContent = localize("No new photo selected", language);
        return;
      }

      if (!allowedAvatarTypes.includes(file.type) || file.size > maxAvatarBytes) {
        warning.hidden = false;
        avatarInput.setCustomValidity(localize("Choose a JPG, PNG or WebP image no larger than 3 MB.", language));
        fileName.textContent = file.name;
        return;
      }

      sourceUrl = URL.createObjectURL(file);
      cropImage = new Image();
      cropImage.onload = function () {
        cropBaseScale = Math.max(cropSize / cropImage.naturalWidth, cropSize / cropImage.naturalHeight);
        cropScale = cropBaseScale;
        cropOffsetX = (cropSize - cropImage.naturalWidth * cropScale) / 2;
        cropOffsetY = (cropSize - cropImage.naturalHeight * cropScale) / 2;
        cropZoom.value = "1";
        drawCrop();
        fileName.textContent = localize("Adjust crop before saving.", language);
        cropDialog.showModal();
      };
      cropImage.onerror = function () {
        warning.textContent = localize("The selected photo could not be loaded. Choose another image.", language);
        warning.hidden = false;
        avatarInput.setCustomValidity(warning.textContent);
        fileName.textContent = file.name;
        releaseSourceImage();
      };
      cropImage.src = sourceUrl;
    });

    avatarForm.addEventListener("submit", function (event) {
      if (event.submitter && event.submitter.hasAttribute("data-remove-avatar")) return;
      var file = avatarInput.files && avatarInput.files[0];
      if (!file) {
        event.preventDefault();
        avatarInput.setCustomValidity(localize("Choose a profile photo before saving.", language));
        avatarInput.reportValidity();
      }
    });
  }

  // ---- Commissioner rating stars ----
  document.querySelectorAll("[data-rating-stars]").forEach(function (group) {
    var labels = Array.from(group.querySelectorAll("[data-rating-value]"));
    var selected = Number(group.querySelector('input[name="rating"]:checked')?.value) || 0;
    var paint = function (rating) {
      labels.forEach(function (label) {
        label.classList.toggle("is-active", Number(label.dataset.ratingValue) <= rating);
      });
    };
    group.addEventListener("change", function (event) {
      if (!event.target.matches('input[name="rating"]')) return;
      selected = Number(event.target.value) || 0;
      paint(selected);
    });
    group.addEventListener("pointerover", function (event) {
      var label = event.target.closest("[data-rating-value]");
      if (label && group.contains(label)) paint(Number(label.dataset.ratingValue));
    });
    group.addEventListener("pointerleave", function () { paint(selected); });
    paint(selected);
  });

  // ---- Keep navigation dropdowns easy to dismiss ----
  var openNavigationMenus = "details.nav-dropdown[open], details.language-menu[open], details.profile-menu[open], details.mobile-menu[open], details.mobile-nav-group[open], details.mobile-category-group[open]";
  document.addEventListener("click", function (event) {
    document.querySelectorAll(openNavigationMenus).forEach(function (d) {
      if (!d.contains(event.target)) d.removeAttribute("open");
    });
  });
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    var openMenus = Array.from(document.querySelectorAll(openNavigationMenus));
    openMenus.forEach(function (menu) { menu.removeAttribute("open"); });
    if (openMenus.length) openMenus[0].querySelector(":scope > summary")?.focus();
  });
})();
